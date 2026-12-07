import { createHmac } from "node:crypto";
import { getSql } from "@/lib/db";

let databaseKey: Promise<string> | undefined;
let lastCleanupAt = 0;
async function keyForRateLimit() {
  const configured = process.env.CHAT_RATE_LIMIT_KEY?.trim() || process.env.BETTER_AUTH_SECRET?.trim();
  if (configured) return configured;
  return databaseKey ??= (async () => {
    const sql = await getSql();
    const [row] = await sql<{ key: string }>`select key from chat_rate_key where id = true`;
    if (!row?.key) throw new Error("rate-limit key unavailable");
    return row.key;
  })().catch((error) => {
    databaseKey = undefined;
    throw error;
  });
}

/** Shared across replicas. The database atomically resets or increments a
 * single bucket. A failed database check must not silently remove the limit. */
export async function checkChatRate(scopeIdentity: string, limit: number): Promise<200 | 429 | 503> {
  if (!scopeIdentity || scopeIdentity.length > 180 || !Number.isInteger(limit) || limit < 1 || limit > 1000) return 503;
  try {
    const bucket = createHmac("sha256", await keyForRateLimit())
      .update("vvvion.chat.rate.v1\0" + scopeIdentity).digest("hex");
    const sql = await getSql();
    const rows = await sql<{ hits: number }>`
      insert into chat_rate_windows as w (bucket, hits, expires_at)
      values (${bucket}, 1, statement_timestamp() + interval '10 minutes')
      on conflict (bucket) do update
      set hits = case when w.expires_at <= statement_timestamp() then 1 else w.hits + 1 end,
          expires_at = case when w.expires_at <= statement_timestamp() then excluded.expires_at else w.expires_at end
      where w.expires_at <= statement_timestamp() or w.hits < ${limit}
      returning hits
    `;
    const now = Date.now();
    if (now - lastCleanupAt >= 60_000) {
      lastCleanupAt = now;
      // Keep the expired index small without locking active buckets or scanning the table.
      await sql`
        with expired as (
          select bucket from chat_rate_windows
          where expires_at <= statement_timestamp()
          order by expires_at limit 1024 for update skip locked
        )
        delete from chat_rate_windows w using expired e where w.bucket = e.bucket
      `.catch(() => { /* A successful rate check remains authoritative. */ });
    }
    return rows.length ? 200 : 429;
  } catch {
    return 503;
  }
}
