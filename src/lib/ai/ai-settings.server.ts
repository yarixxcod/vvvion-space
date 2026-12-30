import { getSql } from "@/lib/db";
import { aiScope, LOST, openText, sealerFor } from "@/lib/seal/seal.server";
import { readMemoryProfile } from "./memory-store.server";
import type { AiSettings, AiSettingsPatch } from "./ai-settings";

const place = (userId: string) => `ai-settings:${userId}`;
export async function readAiSettings(userId: string): Promise<AiSettings> {
  const sql = await getSql();
  const [row] = await sql<{ face: string; prompt: string | null; voice: boolean }>`select face, prompt, voice from ai_settings where user_id = ${userId}`;
  if (!row) return { known: false, face: "pebble", prompt: null, voice: false };
  const prompt = row.prompt === null ? null : await openText(place(userId), row.prompt);
  return { known: true, face: row.face, prompt: prompt === LOST ? null : prompt, voice: row.voice };
}
export async function writeAiSettings(userId: string, patch: AiSettingsPatch): Promise<AiSettings> {
  const sql = await getSql();
  const has = patch.prompt !== undefined, text = patch.prompt?.trim() ?? "";
  const prompt = has && text ? (await sealerFor(aiScope(userId))).text(place(userId), text).body : null;
  await sql`insert into ai_settings (user_id, face, prompt, voice) values (${userId}, ${patch.face ?? "pebble"}, ${prompt}, ${patch.voice ?? false})
    on conflict (user_id) do update set face = coalesce(${patch.face ?? null}::text, ai_settings.face), voice = coalesce(${patch.voice ?? null}::boolean, ai_settings.voice),
      prompt = case when ${has} then excluded.prompt else ai_settings.prompt end, updated_at = now()`;
  // One figure for the account: a face that is chosen takes the place of the look that was worn. The look itself stays on its shelf.
  if (patch.face !== undefined) await sql`update pets set look_id = null where user_id = ${userId} and look_id is not null`;
  return readAiSettings(userId);
}
/** What the assistant wears instead of a face, if anything. */
export async function readWornLook(userId: string) { return (await import("@/lib/pet/look.server")).lookWorn(await getSql(), userId); }

const kept = new Map<string, { at: number; value: Promise<{ on: boolean; off: string[]; texts: string[] }> }>();
export const forgetMemoryCopy = (userId: string) => { kept.delete(userId); };
/** What the account remembers, for an answer in the app: the site sends its own copy, the app has none. */
export async function memoryFor(userId: string, chatId?: string): Promise<{ on: boolean; texts: string[] }> {
  let one = kept.get(userId);
  if (!one || Date.now() - one.at > 60_000) {
    if (kept.size > 500) kept.clear();
    one = { at: Date.now(), value: readMemoryProfile(userId).then((now) => now.ok ? { on: now.settings.enabled, off: now.settings.disabledChats, texts: now.entries.map((row) => row.text) } : { on: false, off: [], texts: [] }) };
    kept.set(userId, one);
  }
  const { on, off, texts } = await one.value.catch(() => ({ on: false, off: [] as string[], texts: [] as string[] }));
  return on && !(chatId && off.includes(chatId)) ? { on: true, texts } : { on: false, texts: [] };
}
