import { getSql, withTransaction } from "@/lib/db";
import { aiScope, mailScope, masters, roomScope, sealerFor, ticketScope } from "./seal.server";
import { SEALED_LIKE } from "./seal";

/** Seals what was written before the key appeared: small portions, one after another, while the site keeps working. */
export type SealState = { key: "ok" | "none" | "bad"; print: string; state: "off" | "running" | "done" | "failed"; sealed: number; note: string; messages: { sealed: number; open: number }; files: { sealed: number; open: number } };

export async function sealState(): Promise<SealState> {
  const sql = await getSql(), { now } = masters();
  const [[work], [words], [files]] = await Promise.all([
    sql<{ state: SealState["state"]; sealed: string; note: string }>`select state, sealed::text as sealed, note from seal_work where id = 1`,
    sql<{ sealed: number; open: number }>`select (count(*) filter (where sealed))::int as sealed, (count(*) filter (where not sealed and body <> ''))::int as open from (select refs is not null as sealed, body from room_messages union all select jsonb_typeof(messages) = 'string' and starts_with(messages #>> '{}', 'vvs1.'), title from saved_chats where user_id is not null) one`,
    sql<{ sealed: number; open: number }>`select (count(*) filter (where sealed))::int as sealed, (count(*) filter (where not sealed))::int as open from (
      select coalesce(left((select c.data from file_chunks c where c.id = f.blob_path order by c.idx limit 1), 5), left(f.data, 5)) = ${SEALED_LIKE.slice(0, 5)} as sealed from room_files f) one`,
  ]);
  return { key: now ? "ok" : process.env.VVVION_CHAT_KEY?.trim() ? "bad" : "none", print: now?.print ?? "", state: work?.state ?? "off", sealed: Number(work?.sealed ?? 0), note: work?.note ?? "", messages: words ?? { sealed: 0, open: 0 }, files: files ?? { sealed: 0, open: 0 } };
}

let running = false;
/** The administrator has kept the key in a safe place and says so with its last six signs. */
export async function startSeal(tail: string): Promise<void> {
  const key = process.env.VVVION_CHAT_KEY?.trim().replace(/=+$/, "") ?? "";
  if (!masters().now) throw new Error("На сервере нет ключа шифрования. Обновите сервер новой командой");
  if (tail.trim().replace(/=+$/, "") !== key.slice(-6)) throw new Error("Это не последние 6 знаков ключа. Посмотрите ключ на сервере");
  const sql = await getSql();
  await sql`update seal_work set state = 'running', note = '', started_at = now(), done_at = null, beat_at = null where id = 1`;
  void sealOn();
}

/** Goes on with a started work, also after a restart of the site. */
export async function sealOn(): Promise<void> {
  if (running || !masters().now) return;
  const sql = await getSql();
  // Two copies of the site must not do the same work.
  const claimed = await sql`update seal_work set beat_at = now() where id = 1 and state = 'running' and (beat_at is null or beat_at < now() - interval '3 minutes') returning id`;
  if (!claimed.length) return;
  running = true;
  try {
    await words();
    await letters();
    await dialogs();
    await pieces();
    await sql`update seal_work set state = 'done', done_at = now(), beat_at = now(), note = '' where id = 1 and state = 'running'`;
    // The old open rows leave the pages of the tables.
    for (const table of ["room_messages", "room_files", "file_chunks", "direct_messages", "support_messages", "saved_chats"]) await sql.query(`vacuum (analyze) ${table}`).catch(() => undefined);
  } catch (error) {
    console.error("[seal]", error instanceof Error ? error.message : "error");
    await sql`update seal_work set state = 'failed', note = ${error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Работа прервалась. Запустите ещё раз, она продолжится с того же места"} where id = 1`.catch(() => undefined);
  } finally { running = false; }
}
async function beat(count: number) {
  const sql = await getSql();
  const [on] = await sql<{ state: string }>`update seal_work set beat_at = now(), sealed = sealed + ${count} where id = 1 returning state`;
  if (on?.state !== "running") throw new Error("Работа остановлена");
  // The visitors of the site go first.
  await new Promise((next) => setTimeout(next, 60));
}

async function words() {
  const sql = await getSql();
  for (let after = "";;) {
    const rows = await sql<{ id: string; room_id: string; body: string; suffix: string | null }>`
      select m.id, m.room_id, m.body, ref.suffix from room_messages m left join circle_story_reply_refs ref on ref.message_id = m.id
      where m.id > ${after} and m.refs is null and m.body <> '' order by m.id limit 200`;
    if (!rows.length) return;
    for (const row of rows) {
      const seal = await sealerFor(roomScope(row.room_id));
      // The link of a story lives apart from the sealed words and leaves with the story.
      const kept = seal.text(row.id, row.suffix && row.body.endsWith(row.suffix) && row.body.length > row.suffix.length ? row.body.slice(0, -row.suffix.length) : row.body);
      await sql`update room_messages set body = ${kept.body}, refs = ${kept.refs}::text[] where id = ${row.id} and refs is null and body = ${row.body}`;
    }
    after = rows.at(-1)!.id;
    await beat(rows.length);
  }
}
/** Conversations with the AI. */
async function dialogs() {
  const sql = await getSql(), { openMessages, sealChat, sealTitle } = await import("@/lib/ai/chat-seal.server");
  for (let after = "";;) {
    const rows = await sql<{ id: string }>`select id from saved_chats where id > ${after} and (title <> '' and title not like ${SEALED_LIKE} or not (jsonb_typeof(messages) = 'string' and starts_with(messages #>> '{}', 'vvs1.'))) order by id limit 50`;
    if (!rows.length) return;
    for (const { id } of rows) await withTransaction(async (tx) => {
      const [row] = await tx<{ user_id: string; title: string; messages: unknown }>`select user_id, title, messages from saved_chats where id = ${id} for update`;
      if (!row) return;
      const title = row.title.startsWith(SEALED_LIKE.slice(0, 5)) ? row.title : await sealTitle(row.user_id, id, row.title, tx);
      await tx`update saved_chats set title = ${title}, messages = ${await sealChat(row.user_id, id, JSON.stringify(await openMessages(id, row.messages, tx)), tx)}::jsonb where id = ${id}`;
    });
    after = rows.at(-1)!.id;
    await beat(rows.length);
  }
}
async function letters() {
  const sql = await getSql();
  for (let after = "";;) {
    const rows = await sql<{ id: string; one: string; two: string; body: string }>`select id, from_user_id as one, to_user_id as two, body from direct_messages where id > ${after} and body <> '' and body not like ${SEALED_LIKE} order by id limit 200`;
    if (!rows.length) break;
    for (const row of rows) await sql`update direct_messages set body = ${(await sealerFor(mailScope(row.one, row.two))).text(row.id, row.body).body} where id = ${row.id} and body = ${row.body}`;
    after = rows.at(-1)!.id;
    await beat(rows.length);
  }
  for (let after = "";;) {
    const rows = await sql<{ id: string; ticket_id: string; body: string }>`select id, ticket_id, body from support_messages where id > ${after} and body <> '' and body not like ${SEALED_LIKE} order by id limit 200`;
    if (!rows.length) return;
    for (const row of rows) await sql`update support_messages set body = ${(await sealerFor(ticketScope(row.ticket_id))).text(row.id, row.body).body} where id = ${row.id} and body = ${row.body}`;
    after = rows.at(-1)!.id;
    await beat(rows.length);
  }
}
async function pieces() {
  const sql = await getSql();
  // Small files stand in the row itself.
  for (let after = "";;) {
    const [row] = await sql<{ id: string; room_id: string; data: string }>`select id, room_id, data from room_files where id > ${after} and data <> '' and left(data, 5) <> ${SEALED_LIKE.slice(0, 5)} order by id limit 1`;
    if (!row) break;
    await sql`update room_files set data = ${(await sealerFor(roomScope(row.room_id))).piece(row.id, "whole", row.data)} where id = ${row.id} and left(data, 5) <> ${SEALED_LIKE.slice(0, 5)}`;
    after = row.id;
    await beat(1);
  }
  // Big ones lie in pieces; so do the files sent to the AI.
  for (let after = "";;) {
    const files = await sql<{ id: string; scope: string }>`
      select id, scope from (select blob_path as id, 'room:' || room_id as scope from room_files where blob_path is not null
        union select id, 'ai:' || user_id from file_uploads where room_id = 'chat' and received = size) one where id > ${after} order by id limit 50`;
    if (!files.length) return;
    for (const file of files) {
      const seal = await sealerFor(file.scope.startsWith("ai:") ? aiScope(file.scope.slice(3)) : file.scope);
      let count = 0;
      for (const { idx } of await sql<{ idx: number }>`select idx from file_chunks where id = ${file.id} and left(data, 5) <> ${SEALED_LIKE.slice(0, 5)} order by idx`) {
        const [part] = await sql<{ data: string }>`select data from file_chunks where id = ${file.id} and idx = ${idx}`;
        if (!part?.data) continue;
        const size = Buffer.from(part.data, "base64").length;
        await sql`update file_chunks set data = ${seal.piece(file.id, Number(idx), part.data)}, bytes = ${size} where id = ${file.id} and idx = ${idx} and left(data, 5) <> ${SEALED_LIKE.slice(0, 5)}`;
        count++;
        await beat(0);
      }
      if (count) await beat(1);
    }
    after = files.at(-1)!.id;
  }
}
