import { getSql, type Sql } from "@/lib/db";
import { isSealed } from "@/lib/seal/seal";
import { aiScope, LOST, openRows, openText, sealerFor } from "@/lib/seal/seal.server";

/**
 * Conversations with the AI in the database. The words and the title are sealed with a key of their owner; what stands in the
 * jsonb column is then one string. Everything that reads or writes saved_chats goes through here.
 */
const words = (id: string) => `chat:${id}`, name = (id: string) => `chat-title:${id}`;

let settled = false;
/** For the first twenty minutes after its first start this version may still be rolled back, and the older one cannot read sealed talks. */
async function ready(sql?: Sql): Promise<boolean> {
  if (settled || process.env.VVVION_SEAL_NOW === "1") return true;
  try {
    const [row] = await (sql ?? await getSql())<{ fresh: boolean }>`select exists (select 1 from _migrations where name = '0132_ai_settings.sql' and applied_at > now() - interval '20 minutes') as fresh`;
    settled = !row?.fresh;
  } catch (error) { if (sql) throw error; settled = true; }
  return settled;
}
/** [messages]: JSON of the list. The answer goes into the column as it is, with "::jsonb". */
export async function sealChat(userId: string, id: string, messages: string, sql?: Sql): Promise<string> {
  if (!await ready(sql)) return messages;
  const seal = await sealerFor(aiScope(userId), sql);
  return seal.on ? JSON.stringify(seal.text(words(id), messages).body) : messages;
}
export async function sealTitle(userId: string, id: string, title: string, sql?: Sql): Promise<string> {
  return await ready(sql) ? (await sealerFor(aiScope(userId), sql)).text(name(id), title).body : title;
}
/** The list of messages. A server without the right key stops here: nothing may be written over words it cannot read. */
export async function openMessages(id: string, value: unknown, sql?: Sql): Promise<unknown[]> {
  let raw = value;
  if (typeof raw === "string") {
    if (isSealed(raw)) {
      raw = await openText(words(id), raw as string, sql);
      if (raw === LOST) throw new Error("Диалог зашифрован ключом, которого нет на этом сервере");
    }
    raw = JSON.parse(raw as string) as unknown;
  }
  return Array.isArray(raw) ? raw : [];
}
export const openTitle = (id: string, title: string, sql?: Sql): Promise<string> => openText(name(id), title, sql);
/** Many conversations at once; the rows are changed in place. One that does not open shows why instead of hiding the rest. */
export async function openChats<T extends { id: string; title?: string | null; messages?: unknown }>(rows: T[], sql?: Sql): Promise<T[]> {
  const sealed = rows.filter((row) => typeof row.messages === "string" && isSealed(row.messages));
  await openRows(rows as { id: string; title: string }[], [{ key: "title", id: (row) => name(row.id) }], sql);
  await openRows(sealed as unknown as { id: string; messages: string }[], [{ key: "messages", id: (row) => words(row.id) }], sql);
  for (const row of rows) {
    if (row.messages === undefined) continue;
    if (row.messages === LOST) { row.messages = [{ id: `lost-${row.id}`.slice(0, 80), role: "assistant", content: LOST, createdAt: 0 }]; continue; }
    try { row.messages = typeof row.messages === "string" ? JSON.parse(row.messages) as unknown : row.messages; } catch { row.messages = []; }
  }
  return rows;
}
