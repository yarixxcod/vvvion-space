import { UPLOAD_MAX_BYTES } from "../files/upload-limit.ts";
import { createServerOnlyFn } from "@tanstack/react-start";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { acceptUpload, claimedMime, serveFile } from "@/lib/social/file-accept";
import { byteRange, bytesResponse } from "@/lib/http/byte-range";
import { SEALED_LIKE } from "@/lib/seal/seal";
import { aiScope, openPiece, roomScope, sealerFor } from "@/lib/seal/seal.server";
import { storedBytesResponse } from "@/lib/http/db-blob";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { lockCirclePair, lockCircleSend } from "./circle-send-policy.server";
import { isSelfRoom } from "./circle-self.server";
import { assertActive } from "@/lib/social/access";
import { chatShareToken } from "@/lib/social/disk-path";
import { grantAchievement } from "@/lib/social/achievements";

export const CIRCLE_MAX = UPLOAD_MAX_BYTES;
const CHUNK_MAX = 2_000_000;
const STREAM_MAX = 16 * 1024 * 1024;
const STREAM_PART = 1_500_000;

type Meta = {
  userId: string;
  roomId: string;
  name: string;
  mime: string;
  size: number;
  received: number;
  next: number;
};

function rootDir(): string {
  return join(process.cwd(), ".data", "circle-files");
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function cleanName(value: string): string {
  const name = value.replace(/[^\p{L}\p{N}._ ()-]+/gu, "").trim().slice(0, 80);
  return name || "файл";
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const requireUser = createServerOnlyFn(async (request: Request, known?: string): Promise<string | Response> => {
  if (known) return known;
  const { auth } = await import("@/lib/auth/server");
  // Use the normal cookie or Authorization header only, never URL credentials.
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

async function assertMember(roomId: string, userId: string, sql?: Sql, requireContact = false): Promise<"dm" | "group"> {
  sql ??= await getSql();
  const rows = await sql<{ kind: string }>`
    select r.kind
    from rooms r
    join room_members m on m.room_id = r.id and m.user_id = ${userId}
    where r.id = ${roomId}
      and (not ${requireContact} or r.kind <> 'dm' or not exists (
        select 1 from room_members p where p.room_id = r.id and p.user_id <> ${userId}
          and circle_has_block(${userId}, p.user_id)
      ))
  `;
  const kind = rows[0]?.kind;
  if (kind !== "dm" && kind !== "group") throw new Error("Переписка не найдена");
  return kind;
}

async function isFriend(me: string, other: string, sql: Sql): Promise<boolean> {
  const { assertAgentRecipient } = await import("./circle-agent.server");
  await assertAgentRecipient(other, sql);
  const rows = await sql<{ n: number }>`
    select count(*) as n from friend_links
    where status = 'accepted' and not circle_has_block(${me}, ${other})
      and ((from_id = ${me} and to_id = ${other}) or (from_id = ${other} and to_id = ${me}))
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

function paths(id: string): { bin: string; meta: string } {
  const dir = rootDir();
  return { bin: join(dir, id), meta: join(dir, `${id}.json`) };
}

async function readMeta(id: string, sql?: Sql, lock = false): Promise<Meta | null> {
  sql ??= await getSql();
  type Row = { user_id: string; room_id: string; name: string; mime: string; size: number; received: number; next_idx: number };
  const rows = lock
    ? await sql<Row>`select user_id, room_id, name, mime, size, received, next_idx from file_uploads where id = ${id} for update`
    : await sql<Row>`select user_id, room_id, name, mime, size, received, next_idx from file_uploads where id = ${id}`;
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    roomId: row.room_id,
    name: row.name,
    mime: row.mime,
    size: Number(row.size),
    received: Number(row.received),
    next: Number(row.next_idx),
  };
}

/** `known`: the person the mobile API has already checked. */
export async function handleCircleUpload(request: Request, known?: string): Promise<Response> {
  const userId = await requireUser(request, known);
  if (userId instanceof Response) return userId;
  if (request.headers.get("content-type") === "application/octet-stream") return takeStream(request, userId);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { message: "Файл не удалось прочитать" });
  }
  const op = typeof body.op === "string" ? body.op : "";
  try {
    if (op === "start") return await startUpload(userId, body);
    if (op === "status") {
      const id = typeof body.id === "string" ? body.id : "";
      const meta = isUuid(id) ? await readMeta(id) : null;
      if (!meta || meta.userId !== userId) throw new Error("Загрузка не найдена");
      return json(200, { received: meta.received });
    }
    if (op === "chunk") return await takeChunk(userId, body);
    if (op === "finish") return await finishUpload(userId, body);
    if (op === "cancel") return await cancelUpload(userId, body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось отправить файл";
    return json(400, { message });
  }
  return json(400, { message: "Неизвестная операция" });
}

async function startUpload(userId: string, body: Record<string, unknown>): Promise<Response> {
  const chat = body.scope === "chat";
  const roomId = chat ? "chat" : typeof body.roomId === "string" ? body.roomId.trim() : "";
  if (!chat) {
    if (!isUuid(roomId)) throw new Error("Переписка не найдена");
    await assertMember(roomId, userId, undefined, true);
  }
  const size = typeof body.size === "number" ? body.size : Number(body.size);
  if (!Number.isFinite(size) || size < 1 || size > CIRCLE_MAX) throw new Error("Файл больше 200 МБ");
  // What is sent to the AI lies on the Disk and takes its space.
  if (chat && size > await (await import("@/lib/social/disk")).diskFree(userId)) throw new Error("На Диске не хватает места для этого файла. Удалите лишнее в Хранилище или добавьте место");
  const name = cleanName(typeof body.name === "string" ? body.name : "файл");
  const mime = claimedMime(typeof body.mime === "string" ? body.mime : "");
  if (!mime || mime === "image/svg+xml" || mime === "text/html" || mime.endsWith("+xml")) throw new Error("Этот тип файла не принимается");
  const id = crypto.randomUUID();
  const sql = await getSql();
  const bytes = Math.round(size);
  await sql`
    insert into file_uploads (id, user_id, room_id, name, mime, size)
    values (${id}, ${userId}, ${roomId}, ${name}, ${mime}, ${bytes})
  `;
  return json(200, { id, flow: true });
}

/** Raw bytes without stops, up to 16 MB in one request: a third less to send than in base64. */
async function takeStream(request: Request, userId: string): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const id = request.headers.get("x-file-id") || query.get("id") || "", offset = Number(request.headers.get("x-file-offset") || query.get("offset") || "x");
  const length = Number(request.headers.get("content-length") || "x");
  if (!isUuid(id) || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > STREAM_MAX || !request.body) return json(400, { message: "Файл не удалось прочитать" });
  const { streamIn, StreamBreak } = await import("@/lib/files/stream-in.server");
  try {
    const received = await streamIn(`circle:${userId}:${id}`, offset, request.body, length, async () => {
      const owner = await readMeta(id);
      if (!owner || owner.userId !== userId) throw new Error("Загрузка не найдена");
      const seal = await sealerFor(owner.roomId === "chat" ? aiScope(userId) : roomScope(owner.roomId));
      return {
        had: owner.received, size: owner.size, part: STREAM_PART, lanes: 2,
        async put(at, bytes, turn) {
          const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
          await turn;
          await withTransaction(async (sql) => {
            const meta = await readMeta(id, sql, true);
            if (!meta || meta.userId !== userId) throw new Error("Загрузка не найдена");
            if (meta.received !== at) throw new StreamBreak("Кусок файла пришёл не по порядку");
            if (at + bytes.byteLength > meta.size) throw new Error("Файл больше заявленного размера");
            await sql`insert into file_chunks (id, idx, data, bytes) values (${id}, ${meta.next}, ${seal.piece(id, meta.next, data)}, ${bytes.byteLength})`;
            await sql`update file_uploads set received = received + ${bytes.byteLength}, next_idx = next_idx + 1 where id = ${id}`;
          });
        },
      };
    });
    return json(200, { received });
  } catch (error) {
    const known = error instanceof Error && /^[А-ЯЁ]/.test(error.message);
    return json(error instanceof StreamBreak ? 409 : known ? 400 : 503, { message: known ? (error as Error).message : "Не удалось отправить файл" });
  }
}

async function takeChunk(userId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) throw new Error("Загрузка не найдена");
  const index = typeof body.index === "number" ? body.index : Number(body.index);
  const data = typeof body.data === "string" ? body.data.replace(/\s/g, "") : "";
  if (!Number.isSafeInteger(index) || index < 0 || data.length > Math.ceil(CHUNK_MAX / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new Error("Файл не удалось прочитать");
  }
  const bytes = Buffer.from(data, "base64");
  if (bytes.length < 1 || bytes.length > CHUNK_MAX) throw new Error("Слишком большой кусок файла");
  // The key of the chat is taken before the transaction: it may have to be made first.
  const owner = await readMeta(id);
  if (!owner || owner.userId !== userId) throw new Error("Загрузка не найдена");
  const seal = await sealerFor(owner.roomId === "chat" ? aiScope(userId) : roomScope(owner.roomId));
  return withTransaction(async (sql) => {
    const meta = await readMeta(id, sql, true);
    if (!meta || meta.userId !== userId) throw new Error("Загрузка не найдена");
    if (index === meta.next - 1) {
      // The piece arrived and only the answer was lost: the sender repeats it.
      const [last] = await sql<{ data: string }>`select data from file_chunks where id = ${id} and idx = ${index}`;
      if (last && (await openPiece(id, index, last.data, sql)).equals(bytes)) return json(200, { received: meta.received });
    }
    if (index !== meta.next) throw new Error("Кусок файла пришёл не по порядку");
    if (meta.received + bytes.length > meta.size) throw new Error("Файл больше заявленного размера");
    await sql`insert into file_chunks (id, idx, data, bytes) values (${id}, ${index}, ${seal.piece(id, index, data)}, ${bytes.length})`;
    await sql`update file_uploads set received = received + ${bytes.length}, next_idx = next_idx + 1 where id = ${id}`;
    return json(200, { received: meta.received + bytes.length });
  });
}

async function cancelUpload(userId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) return json(400, { message: "Загрузка не найдена" });
  return withTransaction(async (sql) => {
    const meta = await readMeta(id, sql, true);
    if (!meta || meta.userId !== userId) return json(200, { ok: true });
    const placed = await sql<{ id: string }>`select id from room_files where id = ${id}`;
    if (placed.length) return json(400, { message: "Файл уже сохранён" });
    await sql`delete from file_chunks where id = ${id}`;
    await sql`delete from file_uploads where id = ${id} and user_id = ${userId}`;
    return json(200, { ok: true });
  });
}

async function signedMime(id: string, claimed: string, sql: Sql): Promise<string> {
  const rows = await sql<{ data: string }>`select data from file_chunks where id = ${id} and idx = 0`;
  const head = (await openPiece(id, 0, rows[0]?.data || "", sql)).subarray(0, 64);
  const mime = acceptUpload(claimed, head);
  if (!mime) throw new Error("Этот тип файла не принимается");
  return mime;
}

/** Files that came to the server before their message. Only inside the transaction that makes it. */
export async function placeUploads(sql: Sql, userId: string, roomId: string, messageId: string, ids: string[]): Promise<void> {
  for (const id of ids) {
    const meta = await readMeta(id, sql, true);
    if (!meta || meta.userId !== userId || meta.roomId !== roomId || meta.received !== meta.size) throw new Error("Файл для отложенного сообщения не найден");
    const mime = await signedMime(id, meta.mime, sql);
    await sql`update file_uploads set mime = ${mime} where id = ${id}`;
    await sql`insert into room_files (id, room_id, message_id, user_id, name, mime, size, data, blob_path) values (${id}, ${roomId}, ${messageId}, ${userId}, ${meta.name}, ${mime}, ${meta.size}, '', ${id})`;
  }
}

async function finishUpload(userId: string, body: Record<string, unknown>): Promise<Response> {
  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) throw new Error("Загрузка не найдена");
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "";
  const attachTo = typeof body.messageId === "string" ? body.messageId.trim() : "";
  if (attachTo && !isUuid(attachTo)) throw new Error("Сообщение не найдено");
  const replyTo = !attachTo && typeof body.replyToId === "string" ? body.replyToId.trim() : "";
  if (replyTo && !isUuid(replyTo)) throw new Error("Сообщение не найдено");

  const owner = await readMeta(id);
  if (!owner || owner.userId !== userId) throw new Error("Загрузка не найдена");
  const seal = owner.roomId === "chat" ? null : await sealerFor(roomScope(owner.roomId));
  const result = await withTransaction(async (sql) => {
    const initial = await readMeta(id, sql);
    if (!initial || initial.userId !== userId) throw new Error("Загрузка не найдена");
    if (initial.roomId === "chat") {
      const meta = await readMeta(id, sql, true);
      if (!meta || meta.received !== meta.size) throw new Error("Файл загрузился не целиком");
      const mime = await signedMime(id, meta.mime, sql);
      await sql`update file_uploads set mime = ${mime} where id = ${id}`;
      return { type: "chat" as const };
    }

    const kind = await assertMember(initial.roomId, userId, sql);
    let peer: string | undefined;
    let own = false;
    if (kind === "dm") {
      const peers = await sql<{ user_id: string }>`
        select user_id from room_members where room_id = ${initial.roomId} and user_id <> ${userId}
      `;
      peer = peers[0]?.user_id;
      own = !peer && await isSelfRoom(sql, initial.roomId, userId);
      if (!peer && !own) throw new Error("Переписка не найдена");
      if (peer) await lockCirclePair(sql, userId, peer);
    }
    // Same order as other message writes: pair, sender, room, then upload row.
    await lockCircleSend(sql, userId, { messages: 0, files: 0 });
    const rooms = await sql<{ id: string }>`select id from rooms where id = ${initial.roomId} for update`;
    if (!rooms.length) throw new Error("Переписка не найдена");
    await assertMember(initial.roomId, userId, sql);
    const meta = await readMeta(id, sql, true);
    if (!meta || meta.received !== meta.size) throw new Error("Файл загрузился не целиком");
    const placed = await sql<{ message_id: string }>`
      select message_id from room_files where id = ${id} and room_id = ${meta.roomId} and user_id = ${userId}
    `;
    // A closed connection after COMMIT must not create a second message on retry.
    if (placed[0]) {
      if (attachTo && attachTo !== placed[0].message_id) throw new Error("Файл уже прикреплён к другому сообщению");
      return { type: "existing" as const, messageId: placed[0].message_id };
    }
    if (kind === "dm" && !own && (!peer || !(await isFriend(userId, peer, sql)))) {
      throw new Error("Этот диалог доступен только друзьям");
    }
    await lockCircleSend(sql, userId, { messages: attachTo ? 0 : 1, files: 1 });
    const mime = await signedMime(id, meta.mime, sql);
    await sql`update file_uploads set mime = ${mime} where id = ${id}`;
    const messageId = attachTo || crypto.randomUUID();
    if (attachTo) {
      const rows = await sql<{ id: string }>`
        select id from room_messages
        where id = ${messageId} and room_id = ${meta.roomId} and user_id = ${userId}
      `;
      if (!rows.length) throw new Error("Сообщение не найдено");
    } else {
      if (replyTo) {
        const target = await sql<{ id: string }>`
          select m.id from room_messages m where m.id = ${replyTo} and m.room_id = ${meta.roomId}
            and not exists (select 1 from circle_hidden_messages h where h.message_id = m.id and h.user_id = ${userId})
        `;
        if (!target.length) throw new Error("Сообщение не найдено");
      }
      const kept = seal?.text(messageId, text) ?? { body: text, refs: null };
      await sql`
        insert into room_messages (id, room_id, user_id, body, refs, reply_to_id)
        values (${messageId}, ${meta.roomId}, ${userId}, ${kept.body}, ${kept.refs}::text[], ${replyTo || null})
      `;
    }
    await sql`
      insert into room_files (id, room_id, message_id, user_id, name, mime, size, data, blob_path)
      values (${id}, ${meta.roomId}, ${messageId}, ${userId}, ${meta.name}, ${mime}, ${meta.size}, '', ${id})
    `;
    await sql`update rooms set updated_at = now() where id = ${meta.roomId}`;
    return { type: "committed" as const, messageId, kind, roomId: meta.roomId, mime, more: Boolean(attachTo) };
  });
  if (result.type === "existing") return json(200, { messageId: result.messageId });
  void grantAchievement(userId, "file").catch(() => undefined);
  if (result.type === "chat") return json(200, { id });
  // The next files of the same message say nothing new.
  if (result.more) return json(200, { messageId: result.messageId });
  const words = text || (result.mime.startsWith("audio/") ? "Голосовое сообщение" : result.mime.startsWith("image/") ? "Фото" : result.mime.startsWith("video/") ? "Видео" : "Файл");
  void import("@/lib/social/push.server").then((mod) => mod.pushRoomMessage(result.roomId, userId, words, true)).catch(() => undefined);
  void import("@/lib/social/telegram.server")
    .then(async ({ notifyUser, senderName }) => {
      const sql = await getSql();
      const members = await sql<{ user_id: string }>`
        select user_id from room_members where room_id = ${result.roomId} and user_id <> ${userId}
          and not circle_has_block(${userId}, user_id)
      `;
      if (!members.length) return;
      const name = await senderName(userId);
      const preview = words;
      const line = result.kind === "group" ? `${name} в группе:\n${preview}` : `Сообщение от ${name}:\n${preview}`;
      await Promise.all(members.map((member) => notifyUser(member.user_id, line)));
    })
    .catch(() => undefined);
  return json(200, { messageId: result.messageId });
}

function applyRange(headers: Headers, range: { start: number; end: number }, size: number): Headers {
  const next = new Headers(headers);
  next.set("accept-ranges", "bytes");
  next.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
  next.set("content-length", String(range.end - range.start + 1));
  return next;
}

async function chunkBody(request: Request, id: string, name: string, mime: string, size: number): Promise<Response | null> {
  const sql = await getSql();
  const listed = await sql<{ idx: number; bytes: number }>`
    select idx, bytes from file_chunks where id = ${id} order by idx
  `;
  if (!listed.length) return null;
  const spans: { idx: number; bytes: number; start: number }[] = [];
  let cursor = 0;
  for (const row of listed) {
    let bytes = Number(row.bytes);
    if (!bytes) {
      const data = await sql<{ data: string }>`select data from file_chunks where id = ${id} and idx = ${row.idx}`;
      bytes = (await openPiece(id, Number(row.idx), data[0]?.data || "")).length;
    }
    spans.push({ idx: Number(row.idx), bytes, start: cursor });
    cursor += bytes;
  }
  const total = cursor || size;
  const filename = cleanName(name);
  const served = serveFile(mime);
  const headers = new Headers({
    "content-type": served.type,
    "content-length": String(total),
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "accept-ranges": "bytes",
    "content-disposition": `${served.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
  });
  const asked = byteRange(request.headers.get("range"), total);
  if (asked === "bad") {
    headers.set("content-range", `bytes */${total}`);
    headers.delete("content-length");
    return new Response(null, { status: 416, headers });
  }
  if (request.method === "HEAD") {
    if (asked) return new Response(null, { status: 206, headers: applyRange(headers, asked, total) });
    return new Response(null, { status: 200, headers });
  }
  const start = asked ? asked.start : 0;
  const end = asked ? asked.end : total - 1;
  const needed = spans.filter((span) => span.start + span.bytes > start && span.start <= end);
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const span = needed[index];
      if (!span) {
        controller.close();
        return;
      }
      index += 1;
      const rows = await sql<{ data: string }>`select data from file_chunks where id = ${id} and idx = ${span.idx}`;
      const raw = rows[0]?.data;
      if (!raw) {
        controller.error(new Error("chunk"));
        return;
      }
      const decoded = await openPiece(id, span.idx, raw);
      const from = Math.max(0, start - span.start);
      const to = Math.min(decoded.length, end - span.start + 1);
      controller.enqueue(from === 0 && to === decoded.length ? decoded : Buffer.from(decoded.subarray(from, to)));
    },
  });
  if (asked) return new Response(stream, { status: 206, headers: applyRange(headers, asked, total) });
  return new Response(stream, { status: 200, headers });
}

export async function readCircleFile(request: Request, id: string, known?: string): Promise<Response> {
  if (!isUuid(id)) return json(404, { message: "Файл не найден" });
  // A published copy of a conversation opens the files that stand in it, without an account.
  const copy = known ? "" : chatShareToken(request.url, request.headers.get("referer"));
  if (copy) {
    const sent = await readMeta(id);
    if (sent && sent.roomId === "chat" && sent.received === sent.size && await (await import("@/lib/ai/share-copy.server")).copyOpensFile(copy, sent.userId, id)) {
      const open = await chunkBody(request, id, sent.name, sent.mime, sent.size);
      if (open) return open;
    }
  }
  const userId = await requireUser(request, known);
  if (userId instanceof Response) return userId;
  const sql = await getSql();
  // `data` (the base64 file) is NOT selected: HEAD / Range / chunked files never need it,
  // and the inline case below reads only the slice it answers with.
  const rows = await sql<{ name: string; mime: string; size: number; room_id: string; blob_path: string | null; chars: number; tail: string | null; sealed: boolean }>`
    select name, mime, size, room_id, blob_path, length(data) as chars, right(data, 2) as tail, data like ${SEALED_LIKE} as sealed
    from room_files f
    where f.id = ${id} and not exists (
      select 1 from circle_hidden_messages h where h.message_id = f.message_id and h.user_id = ${userId}
    )
  `;
  const file = rows[0];
  if (!file) {
    const meta = await readMeta(id);
    if (!meta || meta.userId !== userId || meta.roomId !== "chat" || meta.received !== meta.size) return json(404, { message: "Файл не найден" });
    const body = await chunkBody(request, id, meta.name, meta.mime, meta.size);
    return body ?? json(404, { message: "Файл не найден" });
  }
  try {
    await assertMember(file.room_id, userId);
  } catch (error) {
    return json(403, { message: error instanceof Error ? error.message : "Файл не найден" });
  }
  const filename = cleanName(file.name);
  const served = serveFile(file.mime);
  const headers = new Headers({
    "content-type": served.type,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-disposition": `${served.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
  });
  headers.set("accept-ranges", "bytes");
  if (file.blob_path && isUuid(file.blob_path)) {
    const fromDb = await chunkBody(request, file.blob_path, file.name, file.mime, Number(file.size));
    if (fromDb) return fromDb;
    try {
      const info = await stat(paths(file.blob_path).bin);
      const size = info.size;
      headers.set("content-length", String(size));
      const asked = byteRange(request.headers.get("range"), size);
      if (asked === "bad") {
        headers.set("content-range", `bytes */${size}`);
        headers.delete("content-length");
        return new Response(null, { status: 416, headers });
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: asked ? 206 : 200, headers: asked ? applyRange(headers, asked, size) : headers });
      }
      const stream = createReadStream(paths(file.blob_path).bin, asked ? { start: asked.start, end: asked.end } : undefined);
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        status: asked ? 206 : 200,
        headers: asked ? applyRange(headers, asked, size) : headers,
      });
    } catch {
      return json(404, { message: "Файл не найден" });
    }
  }
  if (file.sealed) {
    const [whole] = await sql<{ data: string }>`select data from room_files where id = ${id}`;
    if (!whole) return json(404, { message: "Файл не найден" });
    return bytesResponse(request, await openPiece(id, "whole", whole.data), headers);
  }
  return storedBytesResponse({
    request,
    headers,
    sql,
    table: "room_files",
    id,
    chars: file.chars,
    tail: file.tail,
    media: /^(video|audio)\//i.test(file.mime),
  });
}
