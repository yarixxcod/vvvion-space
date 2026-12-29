import type { Sql } from "@/lib/db";
import { filePlace, isSealed, keyIdOf, masterOf, messagePlace, newKey, openBytes, refsOf, sealBytes, unwrapKey, type Master } from "./seal.ts";

const getSql = async (): Promise<Sql> => (await import("@/lib/db")).getSql();

/** Shown in place of a message when the server has no key for it: nothing is lost, the right key brings it back. */
export const LOST = "Сообщение зашифровано ключом, которого нет на этом сервере";
let known: { raw: string; now: Master | null; all: Master[] } | null = null;
/** The master key of this server and the older ones, which only open. */
export function masters(): { now: Master | null; all: Master[] } {
  const raw = `${process.env.VVVION_CHAT_KEY ?? ""}|${process.env.VVVION_CHAT_KEY_OLD ?? ""}`;
  if (known?.raw !== raw) {
    const now = masterOf(process.env.VVVION_CHAT_KEY), old = (process.env.VVVION_CHAT_KEY_OLD ?? "").split(/[\s,]+/).flatMap((word) => masterOf(word) ?? []);
    known = { raw, now, all: now ? [now, ...old] : old };
  }
  return known;
}
/** A key is written in the settings but cannot be used: nothing may be quietly saved in the open then. */
const spoiled = () => Boolean(process.env.VVVION_CHAT_KEY?.trim()) && !masters().now;

type Held = { id: string; scope: string; key: Buffer };
const byId = new Map<string, Held>(), byScope = new Map<string, Held>();
const hold = (held: Held, own: boolean) => {
  if (byId.size > 5_000) { byId.clear(); byScope.clear(); }
  byId.set(held.id, held);
  if (own) byScope.set(`${masters().now?.print}|${held.scope}`, held);
  return held;
};
export const roomScope = (id: string) => `room:${id}`;
export const aiScope = (userId: string) => `ai:${userId}`;
export const mailScope = (one: string, two: string) => `mail:${[one, two].sort().join(":")}`;
export const ticketScope = (id: string) => `ticket:${id}`;

async function keyFor(scope: string, given?: Sql): Promise<Held | null> {
  const { now } = masters();
  if (spoiled()) throw new Error("Ключ шифрования на сервере записан с ошибкой. Сообщение не отправлено");
  if (!now) return null;
  const ready = byScope.get(`${now.print}|${scope}`);
  if (ready) return ready;
  // Inside a transaction of somebody else the row may still be rolled back, so nothing of it is remembered.
  const sql = given ?? await getSql();
  const read = async () => (await sql<{ id: string; wrapped: string }>`select id, wrapped from seal_keys where scope = ${scope} and master = ${now.print}`)[0];
  let row = await read();
  if (!row) {
    const made = newKey(now, scope);
    await sql`insert into seal_keys (id, scope, master, wrapped) values (${made.id}, ${scope}, ${now.print}, ${made.wrapped}) on conflict (scope, master) do nothing`;
    row = await read();
  }
  if (!row) throw new Error("Ключ переписки не создался. Попробуйте ещё раз");
  const held = { id: row.id, scope, key: unwrapKey(now, scope, row.id, row.wrapped) };
  return given ? held : hold(held, true);
}

export type Sealer = { on: boolean; text: (messageId: string, body: string) => { body: string; refs: string[] | null }; piece: (fileId: string, index: number | "whole", base64: string) => string };
/** Everything that writes into a chat asks for this first, outside of its transaction. Without a master key words stay as they are. */
export async function sealerFor(scope: string, sql?: Sql): Promise<Sealer> {
  const held = await keyFor(scope, sql);
  return {
    on: held !== null,
    text: (id, body) => held && body ? { body: sealBytes(held.id, held.key, messagePlace(id), Buffer.from(body)), refs: refsOf(body) } : { body, refs: null },
    piece: (id, index, base64) => held && base64 ? sealBytes(held.id, held.key, filePlace(id, index), Buffer.from(base64, "base64")) : base64,
  };
}

async function learn(values: Iterable<string | null | undefined>, given?: Sql): Promise<void> {
  const missing = new Set<string>();
  for (const value of values) if (value && isSealed(value) && !byId.has(keyIdOf(value))) missing.add(keyIdOf(value));
  if (!missing.size) return;
  const sql = given ?? await getSql(), { all, now } = masters();
  for (const row of await sql<{ id: string; scope: string; master: string; wrapped: string }>`select id, scope, master, wrapped from seal_keys where id = any(${[...missing]}::text[])`) {
    const master = all.find((item) => item.print === row.master);
    if (master) try { hold({ id: row.id, scope: row.scope, key: unwrapKey(master, row.scope, row.id, row.wrapped) }, !given && master === now); } catch { console.error(`[seal] the key ${row.id} did not open`); }
  }
}
function open(place: string, value: string): Buffer | null {
  const held = byId.get(keyIdOf(value));
  if (!held) return null;
  try { return openBytes(held.key, place, value); } catch { console.error("[seal] a sealed value did not open"); return null; }
}

/** The words of one message. */
export async function openText(id: string, body: string, sql?: Sql): Promise<string> {
  if (!isSealed(body)) return body;
  await learn([body], sql);
  return open(messagePlace(id), body)?.toString("utf8") ?? LOST;
}
/** Many rows at once: `of` says which message a field belongs to. The rows are changed in place and returned. */
export async function openRows<T extends object, K extends keyof T>(rows: T[], fields: { key: K; id: (row: T) => string | null }[], sql?: Sql): Promise<T[]> {
  const values = rows.flatMap((row) => fields.map((field) => row[field.key] as unknown as string | null));
  await learn(values, sql);
  for (const row of rows) for (const field of fields) {
    const value = row[field.key] as unknown, id = field.id(row);
    if (typeof value === "string" && isSealed(value)) row[field.key] = (id ? open(messagePlace(id), value)?.toString("utf8") ?? LOST : LOST) as T[K];
  }
  return rows;
}
/** The bytes of a piece of a file, sealed or not. */
export async function openPiece(id: string, index: number | "whole", data: string, sql?: Sql): Promise<Buffer> {
  if (!isSealed(data)) return Buffer.from(data, "base64");
  await learn([data], sql);
  const bytes = open(filePlace(id, index), data);
  if (!bytes) throw new Error("Файл зашифрован ключом, которого нет на этом сервере");
  return bytes;
}
/** After the master key was changed or a chat was erased. */
export function forgetKeys() { byId.clear(); byScope.clear(); }
