import { auth } from "@/lib/auth/server";
import { getSql, withTransaction } from "@/lib/db";
import { storedBytesResponse } from "@/lib/http/db-blob";
import { assertActive } from "@/lib/social/access";
import { dueMoment } from "@/lib/social/later-core";
import { preparePostSource } from "@/lib/social/post-rich";

const IMAGE_MAX = 3_000_000;
const VIDEO_MAX = 12_000_000;
const FILE_MAX = 8_000_000;
const TOTAL_MAX = 20_000_000;
const MAX_FILES = 10;

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "text/plain",
  "application/zip",
  "application/x-zip-compressed",
]);

const UUID = /^[0-9a-f-]{36}$/i;
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

type Kind = "image" | "video" | "file";

// `data` (the base64 file) is deliberately not part of the metadata row — see db-blob.ts.
type Stored = { mime: string; name: string; kind: string; chars: number; tail: string | null };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function kindOf(mime: string): Kind {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  return "file";
}

function limitOf(kind: Kind): number {
  if (kind === "image") return IMAGE_MAX;
  if (kind === "video") return VIDEO_MAX;
  return FILE_MAX;
}

function cleanName(value: string): string {
  return value.replace(/[^\p{L}\p{N}._ ()-]+/gu, "").trim().slice(0, 80) || "файл";
}

function magicOk(bytes: Buffer, mime: string): boolean {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mime === "image/png") return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/gif") return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  if (mime === "image/webp") return bytes.length > 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (mime === "video/mp4") return bytes.length > 12 && bytes.toString("ascii", 4, 8) === "ftyp";
  if (mime === "video/webm") return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (mime === "application/pdf") return bytes.toString("ascii", 0, 5) === "%PDF-";
  if (mime === "application/zip" || mime === "application/x-zip-compressed") return bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (mime === "text/plain") return !bytes.includes(0);
  return false;
}

function safeMime(mime: string): string {
  return ALLOWED.has(mime) ? mime : "application/octet-stream";
}

async function requireUser(request: Request): Promise<string | Response> {
  const headers = new Headers(request.headers);
  const token = new URL(request.url).searchParams.get("t");
  if (!headers.get("authorization") && token && /^[A-Za-z0-9]{16,200}$/.test(token)) {
    headers.set("authorization", `Bearer ${token}`);
  }
  const session = await auth.api.getSession({ headers });
  const id = session?.user?.id;
  if (!id) return json(401, { message: "Нужен аккаунт" });
  try {
    await assertActive(id);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Аккаунт заблокирован";
    return json(403, { message });
  }
  return id;
}

async function mediaResponse(request: Request, row: Stored, id: string): Promise<Response> {
  const mime = safeMime(row.mime);
  const inline = row.kind === "image" || row.kind === "video" || row.kind === "audio";
  const ascii = row.name.replace(/[^\w.\- ()]+/g, "_").slice(0, 80) || "file";
  const headers = new Headers();
  headers.set("content-type", mime);
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "private, max-age=300");
  headers.set(
    "content-disposition",
    `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.name)}`,
  );
  return storedBytesResponse({
    request,
    headers,
    sql: await getSql(),
    table: "post_files",
    id,
    chars: row.chars,
    tail: row.tail,
    media: row.kind === "video" || row.kind === "audio",
  });
}

/** [known]: who writes, when the caller has already checked it (the API of the app). */
export async function handlePostPublish(request: Request, known?: string): Promise<Response> {
  const userId = known ?? await requireUser(request);
  if (userId instanceof Response) return userId;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { message: "Запись не дошла" });
  }
  const body = typeof form.get("body") === "string" ? (form.get("body") as string) : "";
  const preparedSource = preparePostSource(body);
  if (preparedSource.error) return json(400, { message: preparedSource.error });
  const text = preparedSource.text;
  const parentRaw = typeof form.get("parentId") === "string" ? (form.get("parentId") as string).trim() : "";
  if (parentRaw && !UUID.test(parentRaw)) return json(400, { message: "Запись не найдена" });
  const laterRaw = form.get("dueAt");
  let dueAt = "";
  if (typeof laterRaw === "string" && laterRaw && !parentRaw) {
    const due = dueMoment(laterRaw);
    if ("error" in due) return json(400, { message: due.error });
    dueAt = due.at;
    try { await (await import("./later.server")).laterPostLimit(userId); } catch (error) { return json(400, { message: error instanceof Error ? error.message : "Не удалось отложить" }); }
  }
  const incoming = form.getAll("file").filter((item): item is File => item instanceof File && item.size > 0);
  if (!text && incoming.length === 0) return json(400, { message: "Напишите текст или приложите файл" });
  if (incoming.length > MAX_FILES) return json(400, { message: "Можно приложить не больше 10 файлов" });

  const prepared: { name: string; mime: string; kind: Kind; size: number; b64: string }[] = [];
  let total = 0;
  for (const file of incoming) {
    const mime = file.type === "image/jpg" ? "image/jpeg" : file.type;
    if (!ALLOWED.has(mime)) return json(400, { message: "Этот тип файла нельзя приложить" });
    const kind = kindOf(mime);
    if (file.size > limitOf(kind)) {
      const label = kind === "image" ? "3 МБ" : kind === "video" ? "12 МБ" : "8 МБ";
      return json(413, { message: `Файл больше ${label}` });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length < 1 || !magicOk(bytes, mime)) return json(400, { message: "Файл не похож на заявленный тип" });
    total += bytes.length;
    if (total > TOTAL_MAX) return json(413, { message: "Вложения вместе больше 20 МБ" });
    prepared.push({
      name: cleanName(file.name),
      mime,
      kind,
      size: bytes.length,
      b64: bytes.toString("base64"),
    });
  }

  const sql = await getSql();
  if (parentRaw) {
    const parent = await sql<{ id: string }>`select id from posts where id = ${parentRaw} and parent_id is null and hidden_at is null`;
    if (!parent.length) return json(400, { message: "Запись не найдена" });
  }
  const recent = await sql<{ n: number }>`
    select count(*) as n from posts
    where user_id = ${userId} and created_at > now() - interval '10 minutes'
  `;
  if (Number(recent[0]?.n ?? 0) >= 12) return json(429, { message: "Слишком много записей подряд. Подождите немного." });
  try {
    const limited = await sql<{ user_id: string }>`
      select user_id from account_limits where user_id = ${userId} and posts_until > now() limit 1
    `;
    if (limited[0]) return json(403, { message: "Публикации временно ограничены" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (!/account_limits|does not exist|relation/i.test(message)) throw err;
  }

  if (!parentRaw) {
    const { FeedModerationError, moderateFeedPost } = await import("./feed-moderation.server");
    try {
      const moderated = await moderateFeedPost(userId, text, prepared.map(({ name, mime }) => ({ name, mime })), request.signal);
      if (moderated) {
        if (known) await assertActive(known);
        else { const active = await requireUser(request); if (active instanceof Response) return active; }
      }
    } catch (error) {
      if (error instanceof FeedModerationError) {
        const result = json(error.status, { message: error.message, code: "moderation_" + error.code });
        if (error.retrySeconds) result.headers.set("Retry-After", String(error.retrySeconds));
        return result;
      }
      return json(503, { message: "Модерация временно недоступна. Пост не опубликован.", code: "moderation_unavailable" });
    }
  }
  if (request.signal.aborted) return json(408, { message: "Публикация отменена" });
  const id = crypto.randomUUID();
  const files: { id: string; name: string; mime: string; size: number; kind: Kind }[] = [];
  try {
    await withTransaction(async tx => {
      await tx`insert into posts (id, user_id, body, parent_id, hidden_at) values (${id}, ${userId}, ${text}, ${parentRaw || null}, ${dueAt ? new Date().toISOString() : null}::timestamptz)`;
      if (dueAt) await tx`insert into scheduled_posts (post_id, user_id, due_at) values (${id}, ${userId}, ${dueAt}::timestamptz)`;
      for (const file of prepared) {
        const fileId = crypto.randomUUID();
        await tx.query(
          `insert into post_files (id, post_id, user_id, name, mime, size, kind, data)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [fileId, id, userId, file.name, file.mime, file.size, file.kind, file.b64],
        );
        const saved = await tx<{ n: number }>`select length(data) as n from post_files where id = ${fileId}`;
        if (Number(saved[0]?.n) !== file.b64.length) throw new Error("short");
        files.push({ id: fileId, name: file.name, mime: file.mime, size: file.size, kind: file.kind });
      }
    });
  } catch {
    return json(500, { message: "Запись или вложение не сохранились. Попробуйте ещё раз." });
  }
  return json(200, { id, files, ...(dueAt ? { dueAt } : {}) });
}

export async function handlePostFile(request: Request, id: string): Promise<Response> {
  if (!UUID.test(id)) return json(404, { message: "Файл не найден" });
  const userId = await requireUser(request);
  if (userId instanceof Response) return userId;
  const sql = await getSql();
  const rows = await sql<Stored>`
    select mime, name, kind, length(data) as chars, right(data, 2) as tail
    from post_files where id = ${id} limit 1
  `;
  const row = rows[0];
  if (!row || !Number(row.chars)) return json(404, { message: "Файл не найден" });
  return mediaResponse(request, row, id);
}

export async function handleSharedPostFile(request: Request, token: string, id: string): Promise<Response> {
  if (!TOKEN.test(token) || !UUID.test(id)) return json(404, { message: "Файл не найден" });
  const sql = await getSql();
  const rows = await sql<Stored>`
    select f.mime, f.name, f.kind, length(f.data) as chars, right(f.data, 2) as tail
    from post_files f
    join post_shares s on s.post_id = f.post_id
    where s.token = ${token} and f.id = ${id}
    limit 1
  `;
  const row = rows[0];
  if (!row || !Number(row.chars)) return json(404, { message: "Файл не найден" });
  return mediaResponse(request, row, id);
}
