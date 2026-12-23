import { getSql } from "@/lib/db";
import { FLOAT_HOURS, floatRate, floatVersion, hourOf } from "./vubli-float.ts";

export type VubliRate = {
  perRubX1000: number;
  version: string;
  /** Next hour, when the rate is counted again. */
  nextAt: string;
  spent24h: number;
  usual24h: number;
  /** One point per hour, oldest first; the last one is the current rate. */
  history: { at: number; perRubX1000: number }[];
};

const HISTORY = 7 * 24;
let cache: { hour: number; rate: Promise<VubliRate> } | undefined;

async function build(hour: number): Promise<VubliRate> {
  const sql = await getSql();
  const from = new Date((hour - FLOAT_HOURS - HISTORY) * 3_600_000).toISOString();
  const to = new Date(hour * 3_600_000).toISOString();
  // Money that left the wallets for goods. Transfers to people and loans are not spending.
  const rows = await sql<{ hour: number | string; spent: number | string }>`
    select floor(extract(epoch from t.created_at) / 3600)::bigint as hour, sum(t.amount)::bigint as spent
    from wallet_transfers t
    where t.created_at >= ${from}::timestamptz and t.created_at < ${to}::timestamptz and t.from_id is not null
      and ((t.to_id is null and t.note not in ('Кредит в минус', 'Возврат кредита'))
        or exists (select 1 from gift_receipts g where g.id = t.id))
    group by 1
  `;
  const spend = new Map(rows.map((row) => [Number(row.hour), Number(row.spent)]));
  const now = floatRate(spend, hour);
  return {
    ...now,
    version: floatVersion(hour),
    nextAt: new Date((hour + 1) * 3_600_000).toISOString(),
    history: Array.from({ length: HISTORY + 1 }, (_, index) => {
      const at = hour - HISTORY + index;
      return { at: at * 3_600_000, perRubX1000: floatRate(spend, at).perRubX1000 };
    }),
  };
}

export function readVubliRate(now = Date.now()): Promise<VubliRate> {
  const hour = hourOf(now);
  if (cache?.hour === hour) return cache.rate;
  const rate = build(hour);
  const entry = { hour, rate };
  cache = entry;
  rate.catch(() => { if (cache === entry) cache = undefined; });
  return rate;
}

/** The rate a buyer has just seen stays valid for ten minutes after the hour turns. */
export async function rateForOrder(seen: string | undefined, now = Date.now()): Promise<{ perRubX1000: number; version: string } | null> {
  const current = await readVubliRate(now);
  if (!seen || seen === current.version) return current;
  const previous = current.history.at(-2);
  if (previous && seen === floatVersion(hourOf(now) - 1) && now % 3_600_000 < 600_000) return { perRubX1000: previous.perRubX1000, version: seen };
  return null;
}
