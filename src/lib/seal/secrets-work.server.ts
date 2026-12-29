import { getSql } from "@/lib/db";
import { lockedNow, lockSecret } from "./secrets";

export const SECRET_TABLES = ["catalog_models", "catalog_providers", "removed_providers", "image_models", "tts_models", "video_models", "voice_engines", "whisper_settings"] as const;
/** A new version that fails its first check is rolled back, and the older one cannot read sealed keys: they wait a little. */
const REST_MS = 20 * 60_000;

/** Seals keys that were typed in the admin panel since the last time. VVVION_SECRETS_OPEN=1 writes them back in the open, before a return to an older version. */
export async function lockSecrets(uptime = process.uptime() * 1000): Promise<number> {
  const mark = lockedNow(), open = process.env.VVVION_SECRETS_OPEN === "1";
  if (!mark || uptime < REST_MS && !open) return 0;
  const sql = await getSql();
  let count = 0;
  for (const table of SECRET_TABLES) {
    // The names of the tables are written above and never come from outside. The values arrive already opened.
    const rows = await sql.query<{ print: string; api_key: string }>(`select distinct md5(api_key) as print, api_key from ${table} where btrim(coalesce(api_key, '')) <> '' and (api_key like 'vvk1.%' and $2 or not starts_with(api_key, $1) and not $2)`, [mark, open]);
    for (const row of rows) {
      const next = open ? row.api_key : lockSecret(row.api_key);
      if (open && next.startsWith("vvk1.")) continue;
      count += (await sql.query(`update ${table} set api_key = $1 where md5(api_key) = $2 returning 1 as one`, [next, row.print])).length;
    }
  }
  if (count) console.info(`[seal] keys of services: ${count} ${open ? "opened" : "sealed"}`);
  return count;
}
/** For the administrator: how many keys lie sealed. */
export async function secretState(): Promise<{ sealed: number; open: number }> {
  const sql = await getSql();
  const [row] = await sql.query<{ sealed: number; open: number }>(`select (count(*) filter (where api_key like 'vvk1.%'))::int as sealed, (count(*) filter (where api_key not like 'vvk1.%'))::int as open from (${SECRET_TABLES.map((table) => `select api_key from ${table} where btrim(coalesce(api_key, '')) <> ''`).join(" union all ")}) one`);
  return row ?? { sealed: 0, open: 0 };
}
