import { getSql, withTransaction } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { openRows, roomScope, sealerFor } from "@/lib/seal/seal.server";
import { dueMoment, LATER_MAX, type LaterMessage } from "./later-core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (value: unknown, words: string) => { if (typeof value !== "string" || !UUID.test(value)) throw new Error(words); return value; };
function moment(value: unknown): string {
  const due = dueMoment(value);
  if ("error" in due) throw new Error(due.error);
  return due.at;
}
/** Said to the person as it is; everything else is a trouble of the server and is tried again. */
const FINAL = /^(Этот диалог доступен только друзьям|Переписка не найдена|Аккаунт|Доступ|Сообщение для ответа не найдено|Файл|Этот тип файла|Этому аккаунту)/;

// ---------- messages ----------

export async function laterList(userId: string, room: unknown): Promise<LaterMessage[]> {
  await assertActive(userId);
  const roomId = id(room, "Переписка не найдена");
  const sql = await getSql();
  const rows = await sql<{ id: string; body: string; due: string; problem: string | null; uploads: string[] }>`
    select id, body, due_at::text as due, problem, uploads from scheduled_messages where user_id = ${userId} and room_id = ${roomId} order by due_at, id limit ${LATER_MAX}`;
  await openRows(rows, [{ key: "body", id: (row) => row.id }]);
  const all = rows.flatMap((row) => row.uploads);
  const files = all.length ? await sql<{ id: string; name: string; mime: string; size: number }>`select id, name, mime, size from file_uploads where user_id = ${userId} and id = any(${all}::text[])` : [];
  const byId = new Map(files.map((file) => [file.id, { ...file, size: Number(file.size) }]));
  return rows.map((row) => ({ id: row.id, body: row.body, dueAt: new Date(row.due).toISOString(), problem: row.problem, files: row.uploads.flatMap((one) => byId.get(one) ?? []) }));
}

export async function laterPut(userId: string, input: { roomId: unknown; body: unknown; uploads?: unknown; replyToId?: unknown; dueAt: unknown }): Promise<{ id: string; dueAt: string }> {
  await assertActive(userId);
  const roomId = id(input.roomId, "Переписка не найдена");
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 4_000) : "";
  const uploads = [...new Set((Array.isArray(input.uploads) ? input.uploads.slice(0, 10) : []).map((one) => id(one, "Файл не найден")))];
  if (!body && !uploads.length) throw new Error("Напишите сообщение или приложите файл");
  const replyTo = input.replyToId == null || input.replyToId === "" ? null : id(input.replyToId, "Сообщение для ответа не найдено");
  const dueAt = moment(input.dueAt);
  const { assertRoomWriter } = await import("./messenger");
  await assertRoomWriter(userId, roomId);
  const key = crypto.randomUUID();
  const kept = (await sealerFor(roomScope(roomId))).text(key, body);
  await withTransaction(async (sql) => {
    await sql`select pg_advisory_xact_lock(57103, hashtext(${userId})) is null`;
    const [count] = await sql<{ n: number }>`select count(*)::int as n from scheduled_messages where user_id = ${userId}`;
    if (Number(count?.n) >= LATER_MAX) throw new Error("Отложено уже 100 сообщений. Удалите лишние");
    if (uploads.length) {
      const ready = await sql<{ id: string }>`select id from file_uploads where user_id = ${userId} and room_id = ${roomId} and received = size and id = any(${uploads}::text[])
        and not exists (select 1 from room_files f where f.id = file_uploads.id) for update`;
      const taken = await sql`select 1 from scheduled_messages where user_id = ${userId} and uploads && ${uploads}::text[] limit 1`;
      if (ready.length !== uploads.length || taken.length) throw new Error("Файл загрузился не целиком. Приложите его ещё раз");
    }
    await sql`insert into scheduled_messages (id, user_id, room_id, body, reply_to_id, uploads, due_at) values (${key}, ${userId}, ${roomId}, ${kept.body}, ${replyTo}, ${uploads}::text[], ${dueAt}::timestamptz)`;
  });
  return { id: key, dueAt };
}

export async function laterChange(userId: string, input: { id: unknown; do: unknown; body?: unknown; dueAt?: unknown }): Promise<{ ok: true }> {
  await assertActive(userId);
  const key = id(input.id, "Этого сообщения уже нет");
  const sql = await getSql();
  const [row] = await sql<{ room_id: string; uploads: string[] }>`select room_id, uploads from scheduled_messages where id = ${key} and user_id = ${userId}`;
  if (!row) throw new Error("Сообщение уже отправлено или удалено");
  // A message that is on its way at this very moment is not touched.
  const free = "Сообщение уже отправляется";
  if (input.do === "delete") {
    const gone = await sql`delete from scheduled_messages where id = ${key} and user_id = ${userId} and (held_until is null or held_until < now()) returning id`;
    if (!gone.length) throw new Error(free);
    if (row.uploads.length) await withTransaction(async (tx) => {
      const lost = await tx<{ id: string }>`delete from file_uploads u where u.user_id = ${userId} and u.id = any(${row.uploads}::text[]) and not exists (select 1 from room_files f where f.id = u.id) returning id`;
      await tx`delete from file_chunks where id = any(${lost.map((one) => one.id)}::text[])`;
    });
  } else if (input.do === "time") {
    const dueAt = moment(input.dueAt);
    const moved = await sql`update scheduled_messages set due_at = ${dueAt}::timestamptz, problem = null, tries = 0 where id = ${key} and user_id = ${userId} and (held_until is null or held_until < now()) returning id`;
    if (!moved.length) throw new Error(free);
  } else if (input.do === "text") {
    const body = typeof input.body === "string" ? input.body.trim().slice(0, 4_000) : "";
    if (!body && !row.uploads.length) throw new Error("Напишите сообщение");
    const kept = (await sealerFor(roomScope(row.room_id))).text(key, body);
    const saved = await sql`update scheduled_messages set body = ${kept.body}, problem = null, tries = 0 where id = ${key} and user_id = ${userId} and (held_until is null or held_until < now()) returning id`;
    if (!saved.length) throw new Error(free);
  } else if (input.do === "now") {
    const [mine] = await claim(key, userId);
    if (!mine) throw new Error(free);
    const problem = await send(mine);
    if (problem) throw new Error(problem);
  } else throw new Error("Действие не найдено");
  return { ok: true };
}

type Due = { id: string; user_id: string; room_id: string; body: string; reply_to_id: string | null; uploads: string[]; tries: number };
/** Held for a few minutes by one worker: a copy that crashed on the way is taken again, and the message still cannot go twice. */
async function claim(one?: string, userId?: string): Promise<Due[]> {
  const sql = await getSql();
  const rows = one
    ? await sql<Due>`update scheduled_messages set held_until = now() + interval '3 minutes', problem = null where id = ${one} and user_id = ${userId ?? ""} and (held_until is null or held_until < now())
        returning id, user_id, room_id, body, reply_to_id, uploads, tries`
    : await sql<Due>`update scheduled_messages set held_until = now() + interval '3 minutes' where id in (
        select id from scheduled_messages where due_at <= now() and problem is null and (held_until is null or held_until < now()) order by due_at, id limit 20 for update skip locked)
        returning id, user_id, room_id, body, reply_to_id, uploads, tries`;
  return openRows(rows, [{ key: "body", id: (row) => row.id }]);
}
/** Null when it went out. The row disappears in the same transaction that makes the message. */
async function send(row: Due): Promise<string | null> {
  const sql = await getSql();
  try {
    const { deliverRoomMessage } = await import("./messenger");
    await deliverRoomMessage(row.user_id, { roomId: row.room_id, body: row.body, files: [], replyToId: row.reply_to_id, later: { id: row.id, uploads: row.uploads } });
    return null;
  } catch (error) {
    const words = error instanceof Error ? error.message : "";
    if (words === "Сообщение уже отправлено или удалено") return null;
    const last = FINAL.test(words) || row.tries >= 9;
    const problem = last ? (FINAL.test(words) ? words : "Не удалось отправить. Попробуйте ещё раз") : null;
    await sql`update scheduled_messages set tries = tries + 1, problem = ${problem}, held_until = ${last ? null : new Date(Date.now() + 60_000).toISOString()}::timestamptz where id = ${row.id}`;
    if (problem) {
      const { pushNotice } = await import("./push.server");
      await pushNotice(row.user_id, "messages", { id: `later:${row.id}`, title: "Отложенное сообщение не ушло", body: problem, url: `/messages/${row.room_id}` }).catch(() => undefined);
    }
    return problem ?? (words && /^[А-ЯЁ]/.test(words) ? words : "Не удалось отправить. Попробуем ещё раз через минуту");
  }
}

// ---------- posts ----------

/** Shown to everyone from this moment, with the time of its appearance. */
async function show(post: string, userId?: string): Promise<boolean> {
  return withTransaction(async (sql) => {
    const [row] = await sql<{ user_id: string }>`delete from scheduled_posts where post_id = ${post} and (${userId ?? null}::text is null or user_id = ${userId ?? null}) returning user_id`;
    if (!row) return false;
    await sql`update posts set hidden_at = null, created_at = now() where id = ${post}`;
    return true;
  });
}
export async function laterPosts(userId: string) {
  await assertActive(userId);
  const sql = await getSql();
  const rows = await sql<{ id: string; body: string; due: string; author: string; image: string | null }>`
    select p.id, p.body, s.due_at::text as due, coalesce(u.name, 'Участник') as author, u.image from scheduled_posts s join posts p on p.id = s.post_id left join "user" u on u.id = p.user_id
    where s.user_id = ${userId} order by s.due_at, p.id limit ${LATER_MAX}`;
  const { filesForFeedPosts } = await import("./feed");
  const files = await filesForFeedPosts(rows.map((row) => row.id));
  return rows.map((row) => ({
    dueAt: new Date(row.due).toISOString(),
    post: { id: row.id, body: row.body, createdAt: row.due, author: row.author, authorId: userId, authorImage: row.image, likes: 0, liked: false, mine: true, replies: 0, parentId: null, files: files.get(row.id) ?? [] },
  }));
}
export async function laterPostChange(userId: string, input: { id: unknown; do: unknown; dueAt?: unknown }): Promise<{ ok: true }> {
  await assertActive(userId);
  const post = id(input.id, "Этой записи уже нет");
  const sql = await getSql();
  const gone = "Запись уже опубликована или удалена";
  if (input.do === "now") { if (!(await show(post, userId))) throw new Error(gone); void earned(userId); }
  else if (input.do === "time") {
    const dueAt = moment(input.dueAt);
    if (!(await sql`update scheduled_posts set due_at = ${dueAt}::timestamptz where post_id = ${post} and user_id = ${userId} returning post_id`).length) throw new Error(gone);
  } else if (input.do === "delete") {
    if (!(await sql`delete from posts where id = ${post} and user_id = ${userId} and exists (select 1 from scheduled_posts s where s.post_id = posts.id) returning id`).length) throw new Error(gone);
  } else throw new Error("Действие не найдено");
  return { ok: true };
}
const earned = async (userId: string) => (await import("./achievements")).grantAchievement(userId, "post");
export async function laterPostLimit(userId: string) {
  const sql = await getSql();
  const [count] = await sql<{ n: number }>`select count(*)::int as n from scheduled_posts where user_id = ${userId}`;
  if (Number(count?.n) >= LATER_MAX) throw new Error("Отложено уже 100 записей. Удалите лишние");
}

// ---------- the clock ----------

let busy = false;
/** Called every few seconds by the server that runs the timers. */
export async function sendDue() {
  if (busy) return;
  busy = true;
  try {
    for (const row of await claim()) await send(row);
    const sql = await getSql();
    // A closed account stays silent; its posts wait and are shown if it is opened again.
    const posts = await sql<{ post_id: string; user_id: string }>`
      select s.post_id, s.user_id from scheduled_posts s left join members m on m.user_id = s.user_id left join account_limits l on l.user_id = s.user_id
      where s.due_at <= now() and m.banned_at is null and (l.suspended_until is null or l.suspended_until < now()) and (l.posts_until is null or l.posts_until < now()) order by s.due_at limit 20`;
    for (const row of posts) if (await show(row.post_id)) void earned(row.user_id);
  } finally { busy = false; }
}
