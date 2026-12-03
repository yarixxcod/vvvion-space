import { signedMirrorOrigin } from "../mirror-identity.server.ts";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { auth, authConfigured } from "@/lib/auth/server";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { releasePrefix, releaseStore, removeRelease, streamObject, streamStoredApk, ReleaseStorageError, type BlobStore, type ReleaseCleanup } from "@/lib/social/release-blob.server";
import { handleDesktopRelease, desktopBytes, desktopLatest, desktopSignature } from "@/lib/social/desktop-release.server";
import { ANDROID_MAX, chunkCount, versionDocument } from "@/lib/social/release-rules";

import { waitUntil } from "@vercel/functions";
import { claimUploadId, clearReleaseFallback, newUpload, readUploadPart, releasePartBytes, releaseReader, saveReleasePart, storedS3Parts, uploadConflict, uploadId, uploadMatches, uploadProgress, type UploadPart, type UploadRow } from "@/lib/social/release-upload.server";

export { versionDocument };

const BUNDLED_CODE = 5;
const BUNDLED_NAME = "2.3.0";
const BUNDLED_FILE = "vvvion-space-2.3.0.apk";
const BUNDLED_NOTES =
  "• Убрана белая полоса сверху при открытии клавиатуры\n• Красивая загрузка при запуске в стиле сайта\n• Экран «Связи нет» с кнопкой «Повторить», если сайт не открылся\n• Обновлены встроенные файлы сайта — запуск быстрее";

export type ReleaseView = {
  source: "live" | "builtin" | "none";
  versionCode: number;
  versionName: string;
  fileName: string;
  changelog: string;
  force: boolean;
  size: number;
};

type LiveRow = UploadRow & {
  version_code: number;
  version_name: string;
  file_name: string;
  changelog: string;
  force_update: boolean;
  ready: boolean;
  storage: string;
};

let bundledCache: Uint8Array | null | undefined;

function json(status: number, body: unknown, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function siteOrigin(request: Request): string {
  const mirror = signedMirrorOrigin();
  if (mirror) return mirror;
  const raw = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = raw.split(",")[0]?.trim() || "";
  const bare = host.split(":")[0]?.toLowerCase() || "";
  if (bare === "localhost" || bare === "127.0.0.1") return `http://${host}`;
  if (bare === "vvvion.space" || bare.endsWith(".vvvion.space")) return `https://${bare}`;
  return "https://vvvion.space";
}

async function bundledBytes(): Promise<Uint8Array | null> {
  if (bundledCache !== undefined) return bundledCache;
  const candidates = [
    fileURLToPath(new URL("./bundled-apk.bin", import.meta.url)),
    join(process.cwd(), "app-seed.apk"),
    join(process.cwd(), "src/lib/social/bundled-apk.bin"),
  ];
  for (const path of candidates) {
    try {
      const bytes = new Uint8Array(await readFile(path));
      if (bytes.byteLength > 1000 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
        bundledCache = bytes;
        return bytes;
      }
    } catch {
      /* next place */
    }
  }
  bundledCache = null;
  return null;
}

async function pref(tx?: Sql): Promise<{ hide: boolean; last: number; slot: number | null }> {
  const sql = tx ?? await getSql();
  const rows = await sql<{ hide_builtin: boolean; last_code: number; active_slot: number | null }>`
    select hide_builtin, last_code, active_slot from app_release_pref where id = 1
  `;
  const row = rows[0];
  return {
    hide: Boolean(row?.hide_builtin),
    last: Number(row?.last_code ?? 0),
    slot: row?.active_slot == null ? null : Number(row.active_slot),
  };
}

async function rowAt(sql: Sql, slot: number, ready?: boolean): Promise<LiveRow | null> {
  const rows = await sql<LiveRow>`
    select slot, version_code, version_name, file_name, changelog, force_update, size, received, next_idx,
      ready, storage, upload_id, chunk_bytes, fallback_from
    from app_release where slot = ${slot} and (${ready ?? null}::boolean is null or ready = ${ready ?? null})
  `;
  return rows[0] ?? null;
}

async function liveRow(tx?: Sql): Promise<LiveRow | null> {
  const sql = tx ?? await getSql();
  const flag = await pref(sql);
  return flag.slot === 1 || flag.slot === 2 ? rowAt(sql, flag.slot, true) : null;
}

async function draftRow(sql: Sql): Promise<LiveRow | null> {
  const flag = await pref(sql);
  return rowAt(sql, flag.slot === 1 ? 2 : 1, false);
}

export async function releaseStatus(sql?: Sql): Promise<{ current: ReleaseView | null; nextCode: number }> {
  const [live, flag, bundled] = await Promise.all([liveRow(sql), pref(sql), bundledBytes()]);
  const floor = Math.max(flag.last, live?.version_code ?? 0, !flag.hide && bundled ? BUNDLED_CODE : 0);
  if (live) {
    return {
      current: {
        source: "live",
        versionCode: live.version_code,
        versionName: live.version_name,
        fileName: live.file_name,
        changelog: live.changelog,
        force: Boolean(live.force_update),
        size: live.size,
      },
      nextCode: floor + 1,
    };
  }
  if (!flag.hide && bundled) {
    return {
      current: {
        source: "builtin",
        versionCode: BUNDLED_CODE,
        versionName: BUNDLED_NAME,
        fileName: BUNDLED_FILE,
        changelog: BUNDLED_NOTES,
        force: false,
        size: bundled.byteLength,
      },
      nextCode: Math.max(floor, BUNDLED_CODE) + 1,
    };
  }
  return { current: null, nextCode: Math.max(floor, 0) + 1 };
}

export async function versionDocumentResponse(request: Request): Promise<Response> {
  const status = await releaseStatus();
  if (!status.current) {
    return json(200, { versionCode: 0, versionName: "0", apkUrl: "", changelog: "", force: false });
  }
  return json(200, versionDocument(siteOrigin(request), status.current));
}

function fileHeaders(name: string, size: number, range?: { start: number; end: number }): Headers {
  const headers = new Headers({
    "content-type": "application/vnd.android.package-archive",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=86400",
    "content-disposition": `attachment; filename="${name.replace(/"/g, "")}"`,
  });
  if (range) {
    headers.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
    headers.set("content-length", String(range.end - range.start + 1));
  } else {
    headers.set("content-length", String(size));
  }
  return headers;
}

function byteRange(header: string | null, size: number): { start: number; end: number } | "bad" | null {
  if (!header) return null;
  const match = /^bytes=(\d+)-(\d*)$/i.exec(header.trim());
  if (!match || size < 1) return "bad";
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) return "bad";
  return { start, end };
}

export async function apkFileResponse(request: Request, name: string): Promise<Response> {
  if (!/^[\w.-]+\.apk$/i.test(name) || name.includes("..")) return new Response("Не найдено", { status: 404 });
  const live = await liveRow();
  if (live && live.file_name === name) return streamLive(request, live);
  const flag = await pref();
  if (!flag.hide && !live && name === BUNDLED_FILE) {
    const bytes = await bundledBytes();
    if (bytes) return bytesResponse(request, BUNDLED_FILE, bytes);
  }
  return new Response("Не найдено", { status: 404 });
}

function bytesResponse(request: Request, name: string, bytes: Uint8Array): Response {
  const range = byteRange(request.headers.get("range"), bytes.byteLength);
  if (range === "bad") return new Response(null, { status: 416, headers: fileHeaders(name, bytes.byteLength) });
  const headers = fileHeaders(name, bytes.byteLength, range || undefined);
  if (request.method === "HEAD") return new Response(null, { status: range ? 206 : 200, headers });
  const slice = range ? bytes.subarray(range.start, range.end + 1) : bytes;
  const body = new Uint8Array(slice.byteLength);
  body.set(slice);
  return new Response(body.buffer as ArrayBuffer, { status: range ? 206 : 200, headers });
}

async function streamLive(request: Request, live: LiveRow): Promise<Response> {
  if (live.storage === "s3") {
    const store = releaseStore();
    if (!store && live.fallback_from !== 0) return new Response("Не найдено", { status: 404 });
    const reader = releaseReader(await getSql(), store, "android", live);
    return streamObject(reader, releasePrefix("android", live.slot, live.upload_id), live.file_name, live.size, request, "application/vnd.android.package-archive", live.chunk_bytes);
  }
  return streamStoredApk(await getSql(), request, live);
}

async function requireAdmin(request: Request): Promise<string | Response> {
  const session = await auth.api.getSession({ headers: request.headers });
  const id = session?.user?.id;
  if (!id) {
    if (!authConfigured && !process.env.DATABASE_URL?.trim()) return "dev-user";
    return json(401, { message: "Нужен аккаунт" });
  }
  try {
    await assertAdmin(id);
  } catch (error) {
    return json(403, { message: error instanceof Error ? error.message : "Недостаточно прав" });
  }
  return id;
}

function cleanVersion(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!/^[0-9]+(\.[0-9]+){1,3}$/.test(name)) throw new Error("Версия в виде 2.4.0");
  return name;
}

function cleanNotes(value: unknown): string {
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  const text = typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "";
  if (text.length > 2000) throw new Error("Текст обновления слишком длинный");
  return text;
}

function discardAndroid(row: LiveRow, cleanup: ReleaseCleanup) {
  if (row.storage === "s3") {
    cleanup(releasePrefix("android", row.slot, row.upload_id), storedS3Parts(row));
  }
}

export async function androidBegin(sql: Sql, body: Record<string, unknown>, cleanup: ReleaseCleanup): Promise<Response> {
  const versionName = cleanVersion(body.versionName);
  const notes = cleanNotes(body.changelog);
  const force = body.force === true;
  const versionCode = Number(body.versionCode);
  const size = Number(body.size);
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 1_000_000) throw new Error("Номер версии не подходит");
  if (!Number.isInteger(size) || size < 1000 || size > ANDROID_MAX) throw new Error("Файл пустой или больше 80 МБ");
  const id = uploadId(body.uploadId);
  const flag = await pref(sql);
  const live = await liveRow(sql);
  const slot = flag.slot === 1 ? 2 : 1;
  const previous = await rowAt(sql, slot);
  for (const existing of [live, previous]) {
    if (!id || !existing || existing.upload_id !== id) continue;
    if (existing.version_code !== versionCode || existing.version_name !== versionName ||
        existing.size !== size || existing.force_update !== force || existing.changelog !== notes) {
      return json(409, uploadConflict());
    }
    return json(200, uploadProgress(existing, existing.ready));
  }
  const bundled = !flag.hide && await bundledBytes();
  const floor = Math.max(flag.last, live?.version_code ?? 0, bundled ? BUNDLED_CODE : 0);
  if (versionCode <= floor) throw new Error("Номер должен быть больше текущего, иначе телефон не предложит обновление");
  const fileName = `vvvion-space-${versionName}.apk`;
  if (!await claimUploadId(sql, "android", id)) return json(409, uploadConflict());
  const next = newUpload(id);
  await clearReleaseFallback(sql, "android", slot);
  await sql`delete from app_release_chunks where slot = ${slot}`;
  await sql`
    insert into app_release (slot, version_code, version_name, file_name, changelog, force_update, size, storage, upload_id, chunk_bytes)
    values (${slot}, ${versionCode}, ${versionName}, ${fileName}, ${notes}, ${force}, ${size}, 's3', ${next.id}, ${next.chunkBytes})
    on conflict (slot) do update set version_code = excluded.version_code, version_name = excluded.version_name, file_name = excluded.file_name,
      changelog = excluded.changelog, force_update = excluded.force_update, size = excluded.size, storage = excluded.storage,
      upload_id = excluded.upload_id, chunk_bytes = excluded.chunk_bytes, received = 0, next_idx = 0, ready = false, fallback_from = null, created_at = now()
  `;
  if (previous) discardAndroid(previous, cleanup);
  return json(200, { received: 0, size, uploadId: next.id, chunkBytes: next.chunkBytes });
}

export async function androidChunk(sql: Sql, store: BlobStore | null, part: UploadPart): Promise<Response> {
  const row = await draftRow(sql);
  const id = uploadId(part.uploadId);
  if (!row || !uploadMatches(row, id)) return json(409, uploadConflict());
  const index = part.index;
  if (!Number.isSafeInteger(index) || index < 0) throw new Error("Кусок файла не принят");
  if (index < row.next_idx) return json(200, uploadProgress(row));
  if (index !== row.next_idx) return json(409, { message: "Кусок пришёл не по порядку", ...uploadProgress(row) });
  const bytes = releasePartBytes("android", row, part);
  let fallback = row.fallback_from;
  if (row.storage === "s3") {
    fallback = await saveReleasePart(sql, store, "android", row, index, bytes);
  } else {
    await sql`
      insert into app_release_chunks (slot, idx, data, bytes)
      values (${row.slot}, ${index}, ${Buffer.from(bytes).toString("base64")}, ${bytes.length})
      on conflict (slot, idx) do nothing
    `;
  }
  const changed = await sql<{ received: number }>`
    update app_release set received = received + ${bytes.length}, next_idx = next_idx + 1, fallback_from = ${fallback}
    where slot = ${row.slot} and not ready and next_idx = ${index} and upload_id is not distinct from ${row.upload_id}::uuid
    returning received
  `;
  return changed[0] ? json(200, uploadProgress({ ...row, received: changed[0].received, fallback_from: fallback })) : json(409, uploadConflict());
}

export async function androidFinish(sql: Sql, id: string | null): Promise<Response> {
  const current = await liveRow(sql);
  if (id && current?.upload_id === id) return json(200, await releaseStatus(sql));
  const draft = await draftRow(sql);
  if (!draft || !uploadMatches(draft, id)) return json(409, uploadConflict());
  if (draft.received !== draft.size || draft.next_idx !== chunkCount(draft.size, draft.chunk_bytes)) throw new Error("Файл отправился не целиком");
  const flipped = await sql<{ slot: number }>`
    with marked as (
      update app_release set ready = true
      where slot = ${draft.slot} and received = size and not ready and upload_id is not distinct from ${draft.upload_id}::uuid
      returning slot, version_code
    )
    insert into app_release_pref (id, active_slot, hide_builtin, last_code)
    select 1, slot, false, version_code from marked
    on conflict (id) do update
      set active_slot = excluded.active_slot, hide_builtin = false, last_code = excluded.last_code
    returning active_slot as slot
  `;
  if (!flipped.length) return json(409, uploadConflict());
  return json(200, await releaseStatus(sql));
}

async function drop(sql: Sql, cleanup: ReleaseCleanup): Promise<Response> {
  const live = await liveRow(sql);
  const flag = await pref(sql);
  const last = Math.max(flag.last, live?.version_code ?? 0, flag.hide ? 0 : BUNDLED_CODE);
  const rows = await sql<LiveRow>`select * from app_release`;
  await clearReleaseFallback(sql, "android");
  await sql`
    with cleared_chunks as (delete from app_release_chunks), cleared as (delete from app_release)
    insert into app_release_pref (id, active_slot, hide_builtin, last_code)
    values (1, null, true, ${last})
    on conflict (id) do update set active_slot = null, hide_builtin = true, last_code = ${last}
  `;
  for (const row of rows) discardAndroid(row, cleanup);
  return json(200, await releaseStatus(sql));
}

export async function handleAppRelease(request: Request): Promise<Response> {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const url = new URL(request.url);
  const store = releaseStore();
  if (request.method === "GET") {
    if (url.searchParams.get("platform") === "windows") return handleDesktopRelease(await getSql(), request, store);
    return json(200, await releaseStatus());
  }
  if (request.method !== "POST") return json(405, { message: "Нельзя" });
  try {
    const binary = request.headers.get("content-type")?.split(";")[0] === "application/octet-stream";
    const id = binary ? uploadId(request.headers.get("x-release-id")) : null;
    if (binary && !id) return json(400, { message: "Нужен номер загрузки" });
    const body = binary ? { op: "chunk", platform: url.searchParams.get("platform"), uploadId: id,
      index: url.searchParams.get("index") } : await request.json() as Record<string, unknown>;
    if (!body || typeof body !== "object") return json(400, { message: "Неверные данные отправки" });
    const windows = body.platform === "windows";
    const op = body.op;
    if (op === "status") {
      const sql = await getSql();
      if (windows) return handleDesktopRelease(sql, request, store, body);
      const requested = uploadId(body.uploadId);
      const live = await liveRow(sql);
      if (requested && live?.upload_id === requested) return json(200, uploadProgress(live, true));
      const row = await draftRow(sql);
      return row && uploadMatches(row, requested) ? json(200, uploadProgress(row)) : json(409, uploadConflict());
    }
    const rawIndex = body.index;
    const part: UploadPart | undefined = op === "chunk" ? {
      index: (typeof rawIndex === "number" || (typeof rawIndex === "string" && /^\d+$/.test(rawIndex))) ? Number(rawIndex) : NaN,
      raw: binary ? await readUploadPart(request) : undefined, data: body.data, uploadId: body.uploadId,
    } : undefined;
    const removed: { prefix: string; parts: number }[] = [];
    const cleanup: ReleaseCleanup = (prefix, parts) => removed.push({ prefix, parts });
    const response = await withTransaction(async (sql) => {
      // The active slot and the draft are changed together, including across serverless instances.
      if (windows) {
        await sql`select id from desktop_release_pref where id = 1 for update`;
        return handleDesktopRelease(sql, request, store, body, part, cleanup);
      }
      await sql`select id from app_release_pref where id = 1 for update`;
      if (op === "begin") return androidBegin(sql, body, cleanup);
      if (op === "chunk" && part) return androidChunk(sql, store, part);
      if (op === "finish") return androidFinish(sql, uploadId(body.uploadId));
      if (op === "drop") return drop(sql, cleanup);
      return json(400, { message: "Неизвестное действие" });
    });
    if (store && removed.length) {
      const task = Promise.all(removed.map(({ prefix, parts }) => removeRelease(store, prefix, parts)));
      waitUntil(task);
    }
    return response;
  } catch (error) {
    if (error instanceof ReleaseStorageError) return json(503, { message: error.message });
    return json(400, { message: error instanceof Error ? error.message : "Не получилось" });
  }
}

export async function handlePublicApp(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Нельзя", { status: 405 });
  try {
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/app/version.json") return await versionDocumentResponse(request);
    if (path === "/app/assets.json") return appAssetsResponse(request);
    if (path === "/app/desktop/latest") return desktopLatest(await getSql(), request);
    if (path.startsWith("/app/desktop/") && path.endsWith(".sig")) {
      return desktopSignature(await getSql(), request, path.slice("/app/desktop/".length));
    }
    if (path.startsWith("/app/desktop/") && path.toLowerCase().endsWith(".exe")) {
      return desktopBytes(await getSql(), releaseStore(), request, path.slice("/app/desktop/".length));
    }
    if (path.startsWith("/app/")) return await apkFileResponse(request, path.slice("/app/".length));
    return new Response("Не найдено", { status: 404 });
  } catch {
    return json(500, { message: "Обновление не открылось" });
  }
}

function appAssetsResponse(request: Request): Response {
  const file = [
    join(process.cwd(), "app-assets.json"),
    join(process.cwd(), ".vercel/output/static/app/assets.json"),
    join(process.cwd(), ".vercel/output/functions/__server.func/app-assets.json"),
  ].find((item) => existsSync(item));
  if (!file) return new Response("Не найдено", { status: 404 });
  return new Response(request.method === "HEAD" ? null : readFileSync(file), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}
