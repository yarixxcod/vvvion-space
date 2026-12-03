import type { Sql } from "@/lib/db";
import { chunkCount, chunkSpan, RELEASE_CHUNK, RELEASE_UPLOAD_CHUNK } from "@/lib/social/release-rules";
import { releasePrefix, ReleaseStorageError, type BlobStore } from "@/lib/social/release-blob.server";

export type ReleasePlatform = "android" | "windows";
export type UploadRow = {
  slot: number;
  upload_id: string | null;
  chunk_bytes: number;
  size: number;
  received: number;
  next_idx: number;
  fallback_from: number | null;
};

export function uploadId(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Некорректный номер загрузки");
  }
  return value.toLowerCase();
}

export function uploadProgress(row: UploadRow, ready = false) {
  return { uploadId: row.upload_id, chunkBytes: row.chunk_bytes, received: row.received, size: row.size, ready, fallback: row.fallback_from != null };
}

export function newUpload(id: string | null) {
  return { id: id ?? crypto.randomUUID(), chunkBytes: id ? RELEASE_UPLOAD_CHUNK : RELEASE_CHUNK };
}

export async function claimUploadId(sql: Sql, platform: ReleasePlatform, id: string | null) {
  if (!id) return true;
  const claimed = await sql<{ upload_id: string }>`
    insert into release_upload_ids (platform, upload_id) values (${platform}, ${id})
    on conflict do nothing returning upload_id
  `;
  return Boolean(claimed[0]);
}

export function uploadMatches(row: UploadRow, id: string | null): boolean {
  return id ? row.upload_id === id : row.chunk_bytes === RELEASE_CHUNK;
}

export function uploadConflict(row?: UploadRow | null) {
  return { message: "Черновик изменился. Начните отправку заново.", ...(row ? { received: row.received } : {}) };
}

export type UploadPart = { index: number; raw?: Uint8Array; data?: unknown; uploadId?: unknown };

export async function readUploadPart(request: Request): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > RELEASE_UPLOAD_CHUNK)) {
    throw new Error("Часть установщика слишком большая");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Файл не удалось прочитать");
  const output = new Uint8Array(declared ? Number(declared) : RELEASE_UPLOAD_CHUNK);
  let offset = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      if (offset + part.value.length > output.length) throw new Error("Часть установщика слишком большая");
      output.set(part.value, offset);
      offset += part.value.length;
    }
    if (declared && offset !== output.length) throw new Error("Часть установщика получена не целиком");
    return output.subarray(0, offset);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function releasePartBytes(kind: ReleasePlatform, row: UploadRow, part: UploadPart): Uint8Array {
  const value = typeof part.data === "string" ? part.data : "";
  if (!part.raw && (value.length > Math.ceil(RELEASE_CHUNK / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))) {
    throw new Error("Файл не удалось прочитать");
  }
  const bytes = part.raw ?? Buffer.from(value, "base64");
  const magic = kind === "android" ? [0x50, 0x4b] : [0x4d, 0x5a];
  if (part.index === 0 && (bytes[0] !== magic[0] || bytes[1] !== magic[1])) {
    throw new Error(kind === "android" ? "Это не установщик" : "Это не установщик Windows");
  }
  const plan = chunkSpan(row.size, part.index, row.chunk_bytes);
  if (!plan.bytes || plan.start !== row.received || bytes.length !== plan.bytes) {
    throw new Error("Размер части установщика не совпадает с ожидаемым");
  }
  return bytes;
}

export async function saveReleasePart(
  sql: Sql, store: BlobStore | null, kind: ReleasePlatform, row: UploadRow, index: number, bytes: Uint8Array,
): Promise<number | null> {
  if (row.fallback_from == null && store) {
    try {
      await store.put(`${releasePrefix(kind, row.slot, row.upload_id)}/${index}`, bytes);
      return null;
    } catch (error) {
      if (!(error instanceof ReleaseStorageError)) throw error;
      console.info("[app-release] switching to database", kind, index);
    }
  }
  await sql`
    insert into release_fallback_chunks (platform, slot, upload_id, part_index, data)
    values (${kind}, ${row.slot}, ${row.upload_id}, ${index}, ${Buffer.from(bytes)})
  `;
  return row.fallback_from ?? index;
}

export async function clearReleaseFallback(sql: Sql, kind: ReleasePlatform, slot?: number) {
  await sql`delete from release_fallback_chunks where platform = ${kind}
    and (${slot ?? null}::smallint is null or slot = ${slot ?? null})`;
}

export function storedS3Parts(row: UploadRow): number {
  return Math.min((row.fallback_from ?? row.next_idx) + 1, chunkCount(row.size, row.chunk_bytes));
}

export function releaseReader(sql: Sql, store: BlobStore | null, kind: ReleasePlatform, row: UploadRow): Pick<BlobStore, "get"> {
  return {
    async get(key) {
      const index = Number(key.slice(key.lastIndexOf("/") + 1));
      if (row.fallback_from == null || index < row.fallback_from) {
        if (!store) throw new ReleaseStorageError("get", new Error("MissingStore"));
        return store.get(key);
      }
      const parts = await sql<{ data: Uint8Array }>`
        select data from release_fallback_chunks where platform = ${kind} and slot = ${row.slot}
          and upload_id is not distinct from ${row.upload_id}::uuid and part_index = ${index}
      `;
      return parts[0]?.data ?? null;
    },
  };
}

export async function* savedParts(sql: Sql, store: BlobStore | null, kind: ReleasePlatform, row: UploadRow) {
  const prefix = releasePrefix(kind, row.slot, row.upload_id);
  const reader = releaseReader(sql, store, kind, row);
  const concurrency = 6;
  for (let start = 0; start < row.next_idx; start += concurrency) {
    const parts = await Promise.all(Array.from({ length: Math.min(concurrency, row.next_idx - start) }, async (_, offset) => {
      const index = start + offset;
      const bytes = await reader.get(`${prefix}/${index}`);
      if (!bytes || bytes.length !== chunkSpan(row.size, index, row.chunk_bytes).bytes) {
        throw new ReleaseStorageError("get", new Error("InvalidPart"));
      }
      return bytes;
    }));
    yield* parts;
  }
}
