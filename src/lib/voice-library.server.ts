import { getSql } from "@/lib/db";
import { openPiece, openText, sealerFor } from "@/lib/seal/seal.server";

/** The voices a person keeps to use again. Sealed by a key of their own, seen by nobody else, gone with one tap. */
export type VoiceSample = { id: string; name: string; seconds: number; words: string };
export const SAMPLES_MAX = 12;
const scope = (userId: string) => `voice:${userId}`;

export async function samplesOf(userId: string): Promise<VoiceSample[]> {
  const sql = await getSql();
  const rows = await sql<VoiceSample>`select id, name, seconds::float8 as seconds, words from voice_samples where user_id = ${userId} order by made_at desc limit ${SAMPLES_MAX}`;
  return Promise.all(rows.map(async (row) => ({ ...row, seconds: Math.round(Number(row.seconds) * 10) / 10, words: await openText(row.id, row.words) })));
}
export async function keepSample(userId: string, input: { name: string; words: string; wav: Buffer; seconds: number }): Promise<string | null> {
  const sql = await getSql(), id = crypto.randomUUID(), seal = await sealerFor(scope(userId));
  const kept = await sql`
    insert into voice_samples (id, user_id, name, words, data, seconds)
    select ${id}, ${userId}, ${input.name}, ${seal.text(id, input.words).body}, ${seal.piece(id, "whole", input.wav.toString("base64"))}, ${input.seconds}
    where (select count(*) from voice_samples where user_id = ${userId}) < ${SAMPLES_MAX} returning id`;
  return kept.length ? id : null;
}
export async function readSample(userId: string, id: string): Promise<{ wav: Buffer; words: string; name: string } | null> {
  const sql = await getSql();
  const [row] = await sql<{ name: string; words: string; data: string }>`select name, words, data from voice_samples where id = ${id} and user_id = ${userId}`;
  return row ? { name: row.name, words: await openText(id, row.words), wav: await openPiece(id, "whole", row.data) } : null;
}
export async function renameSample(userId: string, id: string, name: string) { const sql = await getSql(); await sql`update voice_samples set name = ${name} where id = ${id} and user_id = ${userId}`; }
export async function dropSample(userId: string, id: string) { const sql = await getSql(); await sql`delete from voice_samples where id = ${id} and user_id = ${userId}`; }
