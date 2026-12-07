import { signedMirrorOrigin } from "../mirror-identity.server.ts";
import { createHash } from "node:crypto";
import type { Sql } from "@/lib/db";
import { chunkCount, compareSemver, cleanSignature, exeName, parseUpdatePath, semverNewer, semverOk, updateWanted, updaterBody, RELEASE_MAX_MIB, releaseSizeOk } from "@/lib/social/release-rules";
import { releasePrefix, removeRelease, streamObject, type BlobStore, type ReleaseCleanup } from "@/lib/social/release-blob.server";

import { claimUploadId, clearReleaseFallback, newUpload, releasePartBytes, releaseReader, saveReleasePart, savedParts, storedS3Parts, uploadConflict, uploadId, uploadMatches, uploadProgress, type UploadPart, type UploadRow } from "@/lib/social/release-upload.server";

const PLATFORM = "windows-x86_64";

type Row = UploadRow & {
  version_name: string;
  file_name: string;
  changelog: string;
  signature: string;
  ready: boolean;
  published_at: string | null;
};

function num(value: string | number | null | undefined): number {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? next : 0;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function empty(): Response {
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

function originOf(request: Request): string {
  const mirror = signedMirrorOrigin();
  if (mirror) return mirror;
  const raw = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = raw.split(",")[0]?.trim() || "";
  const bare = host.split(":")[0]?.toLowerCase() || "";
  if (bare === "localhost" || bare === "127.0.0.1") return `http://${host}`;
  if (bare === "vvvion.space" || bare.endsWith(".vvvion.space") || bare.endsWith(".vercel.app")) return `https://${bare}`;
  return "https://vvvion.space";
}

async function pref(sql: Sql): Promise<{ slot: number | null; last: string }> {
  const rows = await sql<{ active_slot: number | null; last_version: string }>`select active_slot, last_version from desktop_release_pref where id = 1`;
  const row = rows[0];
  return { slot: row?.active_slot == null ? null : num(row.active_slot), last: row?.last_version || "" };
}

async function rowAt(sql: Sql, slot: number, ready: boolean): Promise<Row | null> {
  const rows = await sql<Row>`
    select slot, version_name, file_name, changelog, signature, size, received, next_idx, ready, published_at, upload_id, chunk_bytes, fallback_from
    from desktop_release where slot = ${slot} and ready = ${ready}
  `;
  const row = rows[0];
  if (!row) return null;
  return { ...row, slot: num(row.slot), size: num(row.size), received: num(row.received), next_idx: num(row.next_idx) };
}

async function live(sql: Sql): Promise<Row | null> {
  const flag = await pref(sql);
  if (flag.slot !== 1 && flag.slot !== 2) return null;
  return rowAt(sql, flag.slot, true);
}

async function draft(sql: Sql): Promise<Row | null> {
  const flag = await pref(sql);
  return rowAt(sql, flag.slot === 1 ? 2 : 1, false);
}

function view(row: Row, origin: string) {
  return {
    version: row.version_name,
    fileName: row.file_name,
    changelog: row.changelog,
    size: row.size,
    publishedAt: row.published_at,
    url: `${origin}/app/desktop/${row.file_name}`,
  };
}

export async function desktopStatus(sql: Sql, origin = "https://vvvion.space") {
  const row = await live(sql);
  return { platform: "windows" as const, current: row ? view(row, origin) : null };
}

async function discardWindows(store: BlobStore | null, row: Row, cleanup?: ReleaseCleanup) {
  if (!store) return;
  const key = releasePrefix("windows", row.slot, row.upload_id);
  const count = storedS3Parts(row);
  if (cleanup) cleanup(key, count);
  else await removeRelease(store, key, count);
}

export async function desktopBegin(sql: Sql, store: BlobStore | null, body: Record<string, unknown>, cleanup?: ReleaseCleanup): Promise<Response> {
  const version = typeof body.versionName === "string" ? body.versionName.trim() : typeof body.version === "string" ? body.version.trim() : "";
  if (!semverOk(version)) throw new Error("Версия в виде 0.2.0");
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  const notes = typeof body.changelog === "string" ? body.changelog.replace(/\u0000/g, "").trim() : "";
  if (notes.length > 2000) throw new Error("Текст обновления слишком длинный");
  const signature = cleanSignature(body.signature);
  if (!signature) throw new Error("Подпись не подходит");
  const size = num(body.size as number);
  if (!releaseSizeOk("windows", size)) throw new Error(`Размер установщика должен быть от 1 до ${RELEASE_MAX_MIB} МБ`);
  const id = uploadId(body.uploadId);
  const flag = await pref(sql);
  const current = await live(sql);
  const pending = await draft(sql);
  for (const existing of [current, pending]) {
    if (!id || !existing || existing.upload_id !== id) continue;
    if (existing.version_name !== version || existing.size !== size || existing.signature !== signature || existing.changelog !== notes) {
      return json(409, uploadConflict());
    }
    return json(200, uploadProgress(existing, existing.ready));
  }
  if (current && !semverNewer(version, current.version_name)) {
    throw new Error(`Версия должна быть больше активной версии ${current.version_name}`);
  }
  const slot = flag.slot === 1 ? 2 : 1;
  const previous = pending ?? await rowAt(sql, slot, true);
  if (!await claimUploadId(sql, "windows", id)) return json(409, uploadConflict());
  const next = newUpload(id);
  const file = exeName(version);
  await clearReleaseFallback(sql, "windows", slot);
  await sql`
    insert into desktop_release (slot, version_name, file_name, changelog, signature, platform, size, upload_id, chunk_bytes)
    values (${slot}, ${version}, ${file}, ${notes}, ${signature}, ${PLATFORM}, ${size}, ${next.id}, ${next.chunkBytes})
    on conflict (slot) do update set version_name = excluded.version_name, file_name = excluded.file_name,
      changelog = excluded.changelog, signature = excluded.signature, size = excluded.size, upload_id = excluded.upload_id,
      chunk_bytes = excluded.chunk_bytes, fallback_from = null, received = 0, next_idx = 0, ready = false, sha256 = '', published_at = null, created_at = now()
  `;
  if (previous) await discardWindows(store, previous, cleanup);
  return json(200, { received: 0, size, uploadId: next.id, chunkBytes: next.chunkBytes });
}

export async function desktopChunk(sql: Sql, store: BlobStore | null, part: UploadPart): Promise<Response> {
  const id = uploadId(part.uploadId);
  const row = await draft(sql);
  if (!row || !uploadMatches(row, id)) return json(409, uploadConflict());
  const index = part.index;
  if (!Number.isSafeInteger(index) || index < 0) throw new Error("Кусок файла не принят");
  if (index < row.next_idx) return json(200, uploadProgress(row));
  if (index !== row.next_idx) return json(409, { message: "Кусок пришёл не по порядку", ...uploadProgress(row) });
  const bytes = releasePartBytes("windows", row, part);
  const fallback = await saveReleasePart(sql, store, "windows", row, index, bytes);
  const changed = await sql<{ received: number }>`
    update desktop_release set received = received + ${bytes.length}, next_idx = next_idx + 1, fallback_from = ${fallback}
    where slot = ${row.slot} and not ready and next_idx = ${index} and upload_id is not distinct from ${row.upload_id}::uuid
    returning received
  `;
  return changed[0] ? json(200, uploadProgress({ ...row, received: changed[0].received, fallback_from: fallback })) : json(409, uploadConflict());
}

export async function desktopFinish(sql: Sql, store: BlobStore | null, id: string | null = null, origin?: string): Promise<Response> {
  const current = await live(sql);
  if (id && current?.upload_id === id) return json(200, await desktopStatus(sql, origin));
  const row = await draft(sql);
  if (!row || !uploadMatches(row, id)) return json(409, uploadConflict());
  if (row.received !== row.size || row.next_idx !== chunkCount(row.size, row.chunk_bytes)) throw new Error("Файл отправился не целиком");
  const hash = createHash("sha256");
  for await (const bytes of savedParts(sql, store, "windows", row)) hash.update(bytes);
  const flipped = await sql<{ slot: number }>`
    with marked as (
      update desktop_release
      set ready = true, sha256 = ${hash.digest("hex")}, published_at = now()
      where slot = ${row.slot} and received = size and not ready and upload_id is not distinct from ${row.upload_id}::uuid
      returning slot, version_name
    )
    insert into desktop_release_pref (id, active_slot, last_version)
    select 1, slot, version_name from marked
    on conflict (id) do update set active_slot = excluded.active_slot, last_version = excluded.last_version
    returning active_slot as slot
  `;
  if (!flipped.length) return json(409, uploadConflict());
  return json(200, await desktopStatus(sql, origin));
}

export async function desktopDrop(sql: Sql, store: BlobStore | null, cleanup?: ReleaseCleanup, origin?: string): Promise<Response> {
  const rows = await sql<Row>`select * from desktop_release`;
  const flag = await pref(sql);
  const last = rows.reduce((best, row) => (
    row.ready && compareSemver(row.version_name, best) > 0 ? row.version_name : best
  ), flag.last);
  await clearReleaseFallback(sql, "windows");
  await sql`delete from desktop_release`;
  await sql`
    insert into desktop_release_pref (id, active_slot, last_version)
    values (1, null, ${last})
    on conflict (id) do update set active_slot = null, last_version = ${last}
  `;
  for (const row of rows) await discardWindows(store, row, cleanup);
  return json(200, await desktopStatus(sql, origin));
}

export async function desktopUpdate(sql: Sql, request: Request): Promise<Response> {
  const path = parseUpdatePath(new URL(request.url).pathname);
  if (!path || !updateWanted(path)) return empty();
  const row = await live(sql);
  if (!row || !semverNewer(row.version_name, path.version)) return empty();
  const origin = originOf(request);
  return json(200, updaterBody({
    version: row.version_name,
    notes: row.changelog,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : new Date().toISOString(),
    url: `${origin}/app/desktop/${row.file_name}`,
    signature: row.signature,
  }));
}

export async function desktopLatest(sql: Sql, request: Request): Promise<Response> {
  const row = await live(sql);
  if (!row) return new Response("Не найдено", { status: 404 });
  return Response.redirect(`${originOf(request)}/app/desktop/${row.file_name}`, 302);
}

export async function desktopSignature(sql: Sql, request: Request, name: string): Promise<Response> {
  const row = await live(sql);
  if (!row || (name !== "latest.sig" && name !== row.file_name + ".sig")) {
    return new Response("Не найдено", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const signature = cleanSignature(row.signature);
  if (!signature) return new Response("Не найдено", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(request.method === "HEAD" ? null : signature + "\n", {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${row.file_name}.sig"`,
      "cache-control": "no-store",
    },
  });
}

export async function desktopBytes(sql: Sql, store: BlobStore | null, request: Request, name: string): Promise<Response> {
  if (!/^[\w.-]+\.exe$/i.test(name) || name.includes("..")) return new Response("Не найдено", { status: 404 });
  const row = await live(sql);
  if (!row || row.file_name !== name) return new Response("Не найдено", { status: 404 });
  if (!store && row.fallback_from !== 0) return new Response("Не найдено", { status: 404 });
  return streamObject(releaseReader(sql, store, "windows", row), releasePrefix("windows", row.slot, row.upload_id), row.file_name, row.size, request, "application/octet-stream", row.chunk_bytes);
}

export async function handleDesktopRelease(
  sql: Sql, request: Request, store: BlobStore | null, body?: Record<string, unknown>, part?: UploadPart, cleanup?: ReleaseCleanup,
): Promise<Response> {
  const origin = originOf(request);
  if (request.method === "GET") return json(200, await desktopStatus(sql, origin));
  const op = body?.op;
  if (op === "status") {
    const id = uploadId(body?.uploadId);
    const published = await live(sql);
    if (id && published?.upload_id === id) return json(200, uploadProgress(published, true));
    const row = await draft(sql);
    return row && uploadMatches(row, id) ? json(200, uploadProgress(row)) : json(409, uploadConflict());
  }
  if (op === "begin") return desktopBegin(sql, store, body || {}, cleanup);
  if (op === "chunk" && part) return desktopChunk(sql, store, part);
  if (op === "finish") return desktopFinish(sql, store, uploadId(body?.uploadId), origin);
  if (op === "drop") return desktopDrop(sql, store, cleanup, origin);
  return json(400, { message: "Неизвестное действие" });
}
