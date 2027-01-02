import { createServerOnlyFn } from "@tanstack/react-start";
import { Zip, ZipPassThrough } from "fflate";
import { getSql, withTransaction } from "@/lib/db";
import { playbackType } from "@/lib/music/tags";
import { storedBytesResponse } from "@/lib/http/db-blob";
import { assertActive } from "@/lib/social/access";
import { DISK_ID, chatShareToken, diskPath } from "@/lib/social/disk-path";
import { isPremium, PREMIUM_DISK } from "@/lib/social/premium";

export const DISK_BASE = 100 * 1024 * 1024;
export const DISK_STEP = 100 * 1024 * 1024;
export const DISK_COST = 1000;
const MIN_FREE = 200_000;
const AUDIO_MAX = 4_000_000;
const IMAGE_MAX = 8_000_000;

export type DiskFile = {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  kind: "image" | "audio" | "file";
  folderId: string | null;
  createdAt: string;
  /** The person sent it to the AI; the rest was made by the AI. */
  sent: boolean;
  url: string;
};

export type DiskFolder = {
  id: string;
  name: string;
};

export type DiskSnapshot = {
  used: number;
  quota: number;
  folders: DiskFolder[];
  files: DiskFile[];
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function newId(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Uploads of the chat have UUIDs, pictures sent with a question have their own mark. */
export const isSent = (id: string) => id.startsWith("in-") || /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(id);

export function diskName(value: string): string {
  const name = value.replace(/[^\p{L}\p{N}._ ()-]+/gu, "").trim().slice(0, 80);
  if (!name || name === "." || name === "..") throw new Error("Так не назвать");
  return name;
}

function cleanName(value: string, fallback: string): string {
  try {
    return diskName(value);
  } catch {
    return fallback;
  }
}

export async function quotaOf(userId: string): Promise<{ used: number; quota: number }> {
  const sql = await getSql();
  await sql`
    insert into disk_accounts (user_id, bonus_bytes)
    values (${userId}, 0)
    on conflict (user_id) do nothing
  `;
  const rows = await sql<{ used: number | string; bonus: number | string }>`
    select disk_used(${userId}) as used, bonus_bytes as bonus
    from disk_accounts
    where user_id = ${userId}
  `;
  const used = Number(rows[0]?.used ?? 0);
  const bonus = Number(rows[0]?.bonus ?? 0);
  const extra = (await isPremium(userId)) ? PREMIUM_DISK : 0;
  return { used, quota: DISK_BASE + (Number.isFinite(bonus) ? bonus : 0) + extra };
}

export async function diskFree(userId: string): Promise<number> {
  const { used, quota } = await quotaOf(userId);
  return Math.max(0, quota - used);
}

export async function assertDiskRoom(userId: string): Promise<string | null> {
  const free = await diskFree(userId);
  if (free < MIN_FREE) return "На диске нет места. В магазине можно докупить ещё 100 МБ.";
  return null;
}

async function putFile(
  userId: string,
  name: string,
  mime: string,
  kind: "image" | "audio",
  bytes: Uint8Array,
  id = newId(),
): Promise<string | "full"> {
  if (bytes.length < 32) throw new Error("Файл пустой");
  const sql = await getSql();
  await sql`
    insert into disk_accounts (user_id, bonus_bytes)
    values (${userId}, 0)
    on conflict (user_id) do nothing
  `;
  const data = Buffer.from(bytes).toString("base64");
  const extra = (await isPremium(userId)) ? PREMIUM_DISK : 0;
  // The account is held: files that come at the same moment are counted one after another.
  const rows = await withTransaction(async (sql) => { await sql`select 1 from disk_accounts where user_id = ${userId} for update`; return sql<{ id: string }>`
    with room as (
      select ${DISK_BASE}::bigint + ${extra}::bigint + bonus_bytes - disk_used(${userId}) as free
      from disk_accounts
      where user_id = ${userId}
    )
    insert into disk_files (id, user_id, name, mime, bytes, kind, data)
    select ${id}, ${userId}, ${name}, ${mime}, ${bytes.length}, ${kind}, ${data}
    where exists (select 1 from room where free >= ${bytes.length})
    on conflict (id) do nothing
    returning id
  `; });
  if (!rows[0]?.id) return "full";
  void import("@/lib/social/push.server")
    .then((mod) => mod.pushDiskLevel(userId))
    .catch(() => undefined);
  return diskPath(rows[0].id);
}

/** Store server-generated speech through the same owner/quota checks as other voice files. */
export async function storeDiskVoice(userId: string, bytes: Uint8Array): Promise<string | "full" | null> {
  if (bytes.length < 48 || bytes.length > AUDIO_MAX) return null;
  return putFile(userId, `vvvion-voice-${new Date().toISOString().replace(/[:.]/g, "-")}.ogg`, "audio/ogg", "audio", bytes);
}

const SENT = "in-";
/** Pictures that the person showed to the AI stay on the Disk. The same picture is kept once; a full Disk does not stop the answer. */
export async function keepSentImages(userId: string, content: unknown): Promise<void> {
  if (!Array.isArray(content)) return;
  const { createHash } = await import("node:crypto");
  for (const part of content.slice(0, 12) as { type?: unknown; image_url?: { url?: unknown } }[]) {
    const url = part?.type === "image_url" ? part.image_url?.url : null;
    if (typeof url !== "string" || !url.startsWith("data:image/")) continue;
    await storeDiskImage(userId, url, SENT + createHash("sha256").update(`${userId}\0${url}`).digest("base64url").slice(0, 32));
  }
}

export async function storeDiskImage(userId: string, dataUrl: string, id?: string): Promise<string | "full" | null> {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/_=\s-]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  let mime = (match[1] || "").toLowerCase().split(";")[0] || "";
  if (mime === "image/jpg") mime = "image/jpeg";
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(mime)) return null;
  let body = (match[2] || "").replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = body.length % 4;
  if (pad) body += "=".repeat(4 - pad);
  let bytes: Buffer;
  try {
    bytes = Buffer.from(body, "base64");
  } catch {
    return null;
  }
  if (bytes.length < 32 || bytes.length > IMAGE_MAX) return null;
  const stamp = new Date();
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const ext = mime === "image/jpeg" ? "jpg" : mime.slice(6);
  const name = `vvvion-${stamp.getFullYear()}${pad2(stamp.getMonth() + 1)}${pad2(stamp.getDate())}-${pad2(stamp.getHours())}${pad2(stamp.getMinutes())}${pad2(stamp.getSeconds())}.${ext}`;
  return putFile(userId, id ? name.replace("vvvion-", "photo-") : name, mime, "image", bytes, id);
}

const requireUser = createServerOnlyFn(async (request: Request): Promise<string | Response> => {
  const { auth } = await import("@/lib/auth/server");
  const session = await auth.api.getSession({ headers: request.headers });
  const id = session?.user?.id;
  if (!id) return json(401, { message: "Нужен аккаунт" });
  try {
    await assertActive(id);
  } catch (error) {
    return json(403, { message: error instanceof Error ? error.message : "Аккаунт закрыт" });
  }
  return id;
});

/**
 * Validator for a stored file, computed INSIDE the database: only a 32-char digest and
 * the size leave Neon. (The old tag hashed the bytes in Node, so every revalidation
 * — `no-cache` means every page view — pulled the whole file out of the database
 * just to answer 304.) Content-derived, so replacing an audio file still changes it.
 */
async function fileResponse(request: Request, id: string, ownerId: string, download: boolean): Promise<Response> {
  const sql = await getSql();
  const rows = await sql<{ mime: string; name: string; chars: number; tail: string | null; tag: string }>`
    select mime, name, length(data) as chars, right(data, 2) as tail, md5(data) as tag
    from disk_files where id = ${id} and user_id = ${ownerId} limit 1
  `;
  const row = rows[0];
  if (!row) return json(404, { message: "Файл не найден" });
  const etag = `W/"${row.tag}"`;
  const headers = new Headers({
    "content-type": playbackType(row.name, row.mime || ""),
    "cache-control": "private, no-cache",
    etag,
    "x-content-type-options": "nosniff",
  });
  const filename = cleanName(row.name, "file");
  headers.set(
    "content-disposition",
    `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  if (!request.headers.get("range") && request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return storedBytesResponse({
    request,
    headers,
    sql,
    table: "disk_files",
    id,
    chars: row.chars,
    tail: row.tail,
    media: /^(video|audio)\//i.test(playbackType(row.name, row.mime || "")),
  });
}

export const readDiskFile = createServerOnlyFn(async (request: Request, id: string): Promise<Response> => {
  if (!DISK_ID.test(id)) return json(404, { message: "Файл не найден" });
  const sql = await getSql();
  const meta = await sql<{ user_id: string }>`
    select user_id from disk_files where id = ${id} limit 1
  `;
  const ownerId = meta[0]?.user_id;
  // A file sent to the AI lies in pieces, its own reader checks the owner.
  if (!ownerId) return (await import("@/lib/social/circle-files")).readCircleFile(request, id);
  const page = new URL(request.url);
  const share = page.searchParams.get("s") || "";
  let allowed = false;
  if (share && DISK_ID.test(share) && !isSent(id)) {
    const open = await sql<{ ok: number }>`
      select 1 as ok from disk_shares where token = ${share} and user_id = ${ownerId} limit 1
    `;
    allowed = Boolean(open[0]);
  }
  const chat = chatShareToken(request.url, request.headers.get("referer"));
  if (!allowed && chat) allowed = await (await import("@/lib/ai/share-copy.server")).copyOpensFile(chat, ownerId, id);
  if (!allowed) {
    const { auth } = await import("@/lib/auth/server");
  const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user?.id;
    if (!userId || userId !== ownerId) return json(404, { message: "Файл не найден" });
    try {
      await assertActive(userId);
    } catch (error) {
      return json(403, { message: error instanceof Error ? error.message : "Аккаунт закрыт" });
    }
  }
  const download = new URL(request.url).searchParams.get("dl") === "1";
  return fileResponse(request, id, ownerId, download);
});

async function replaceAudio(userId: string, form: FormData): Promise<Response> {
  const id = typeof form.get("id") === "string" ? String(form.get("id")) : "";
  if (!DISK_ID.test(id)) return json(404, { message: "Файл не найден" });
  const file = form.get("file");
  if (!(file instanceof File)) return json(400, { message: "Нет файла" });
  if (file.size < 32 || file.size > AUDIO_MAX) return json(400, { message: "После правки файл пустой или больше 4 МБ" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sql = await getSql();
  await sql`
    insert into disk_accounts (user_id, bonus_bytes)
    values (${userId}, 0)
    on conflict (user_id) do nothing
  `;
  const owned = await sql<{ id: string }>`
    select id from disk_files where id = ${id} and user_id = ${userId} and kind = 'audio'
  `;
  if (!owned[0]) return json(404, { message: "Файл не найден" });
  const extra = (await isPremium(userId)) ? PREMIUM_DISK : 0;
  const data = Buffer.from(bytes).toString("base64");
  const rows = await sql<{ id: string }>`
    with room as (
      select (
        ${DISK_BASE}::bigint + ${extra}::bigint + a.bonus_bytes
        - disk_used(${userId})
        + f.bytes
      ) as free
      from disk_accounts a
      join disk_files f on f.user_id = a.user_id
      where a.user_id = ${userId} and f.id = ${id} and f.kind = 'audio'
    )
    update disk_files
    set data = ${data}, bytes = ${bytes.length}
    where id = ${id} and user_id = ${userId} and kind = 'audio'
      and exists (select 1 from room where free >= ${bytes.length})
    returning id
  `;
  if (!rows[0]) return json(409, { message: "На диске нет места" });
  return json(200, { ok: true });
}

export async function uploadVoice(request: Request): Promise<Response> {
  const userId = await requireUser(request);
  if (userId instanceof Response) return userId;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { message: "Нет записи" });
  }
  if (form.get("op") === "replace") return replaceAudio(userId, form);
  const file = form.get("file");
  if (!(file instanceof File)) return json(400, { message: "Нет записи" });
  const mime = (file.type || "audio/webm").split(";")[0].trim().toLowerCase();
  if (!mime.startsWith("audio/") && mime !== "video/webm") return json(400, { message: "Нужен звуковой файл" });
  if (file.size < 400 || file.size > AUDIO_MAX) return json(400, { message: "Запись слишком короткая или больше 4 МБ" });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const storedMime = mime === "video/webm" ? "audio/webm" : mime;
  const ext = storedMime.includes("mp4") ? "m4a" : storedMime.includes("mpeg") ? "mp3" : storedMime.includes("ogg") ? "ogg" : storedMime.includes("wav") ? "wav" : "webm";
  let stored: string | "full";
  try {
    stored = await putFile(userId, cleanName(file.name, `voice.${ext}`), storedMime, "audio", bytes);
  } catch (error) {
    return json(400, { message: error instanceof Error ? error.message : "Не удалось сохранить запись" });
  }
  if (stored === "full") return json(409, { message: "На диске нет места. В кошельке можно докупить ещё 100 МБ." });
  return json(200, { url: stored, name: cleanName(file.name, `voice.${ext}`), mime: storedMime, bytes: bytes.length });
}

export async function zipDisk(request: Request): Promise<Response> {
  const userId = await requireUser(request);
  if (userId instanceof Response) return userId;
  const sql = await getSql();
  const rows = await sql<{ id: string; name: string; mime: string; folder: string | null }>`
    select f.id, f.name, f.mime, d.name as folder from disk_files f
    left join disk_folders d on d.id = f.folder_id and d.user_id = f.user_id
    where f.user_id = ${userId}
    order by f.created_at asc
    limit 2000
  `;
  if (!rows.length) return json(404, { message: "Диск пуст" });
  const names: string[] = [];
  const used = new Set<string>();
  rows.forEach((row, index) => {
    let name = cleanName(row.name, `file-${index + 1}`);
    if (!name.includes(".")) {
      const ext = row.mime === "image/jpeg" ? "jpg" : row.mime.startsWith("image/") ? row.mime.slice(6) : row.mime.includes("mp4") ? "m4a" : "webm";
      name = `${name}.${ext}`;
    }
    if (row.folder) name = `${cleanName(row.folder, "folder")}/${name}`;
    const base = name;
    let n = 2;
    while (used.has(name)) {
      const dot = base.lastIndexOf(".");
      name = dot > 0 ? `${base.slice(0, dot)}-${n}${base.slice(dot)}` : `${base}-${n}`;
      n += 1;
    }
    used.add(name);
    names.push(name);
  });
  // One file at a time, and the next one only when the last has gone: a big disk does not stand in the memory whole and does not stop the site.
  let at = 0, out: ReadableStreamDefaultController<Uint8Array>;
  const zip = new Zip((error, chunk, last) => { if (error) out.error(error); else { if (chunk.length) out.enqueue(chunk); if (last) out.close(); } });
  const body = new ReadableStream<Uint8Array>({
    start(controller) { out = controller; },
    async pull() {
      for (;;) {
        const row = rows[at], name = names[at];
        if (!row || !name) { zip.end(); return; }
        at += 1;
        const [file] = await sql<{ data: string }>`select data from disk_files where id = ${row.id} and user_id = ${userId}`;
        if (!file) continue; // removed meanwhile
        const entry = new ZipPassThrough(name);
        zip.add(entry);
        entry.push(new Uint8Array(Buffer.from(file.data, "base64")), true);
        return;
      }
    },
  }, { highWaterMark: 0 });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": "attachment; filename=\"vvvion-disk.zip\"",
      "cache-control": "no-store",
    },
  });
}

export async function readDisk(userId: string, mobile?: { folderId: string | null }): Promise<DiskSnapshot> {
  const sql = await getSql();
  // Mobile GETs never create account rows. Read the same defaults and Premium quota.
  const snapshot = mobile ? (await sql<{ used: string | number; bonus: string | number }>`
    select disk_used(${userId}) as used,
           coalesce((select bonus_bytes from disk_accounts where user_id = ${userId}), 0) as bonus
  `)[0] : null;
  const { used, quota } = snapshot ? {
    used: Number(snapshot.used),
    quota: DISK_BASE + Number(snapshot.bonus) + ((await isPremium(userId)) ? PREMIUM_DISK : 0),
  } : await quotaOf(userId);
  const rows = await sql<{
    id: string;
    name: string;
    mime: string;
    bytes: number;
    kind: string;
    folder_id: string | null;
    created_at: string;
  }>`
    select id, name, mime, bytes, kind, folder_id, created_at::text as created_at
    from (
      select id, user_id, name, mime, bytes, kind, folder_id, created_at from disk_files
      union all
      select id, user_id, name, mime, size, case when mime like 'image/%' then 'image' when mime like 'audio/%' then 'audio' else 'file' end, folder_id, created_at
      from file_uploads where room_id = 'chat' and received = size
    ) all_files
    where user_id = ${userId}
      and (not ${Boolean(mobile)} or folder_id is not distinct from ${mobile?.folderId ?? null}::text)
    order by created_at desc
    limit ${mobile ? 200 : 2000}
  `;
  const folders = await sql<{ id: string; name: string }>`
    select id, name from disk_folders
    where user_id = ${userId}
      and (${mobile?.folderId ?? null}::text is null or id = ${mobile?.folderId ?? null})
    order by lower(name)
    limit ${mobile ? 200 : null}
  `;
  return {
    used,
    quota,
    folders,
    files: rows.map((row) => ({
      id: row.id,
      name: row.name,
      mime: row.mime,
      bytes: Number(row.bytes),
      kind: row.kind === "audio" ? "audio" : row.kind === "file" ? "file" : "image",
      folderId: row.folder_id,
      createdAt: row.created_at,
      sent: isSent(row.id),
      url: diskPath(row.id),
    })),
  };
}
