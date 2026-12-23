import { getSql } from "@/lib/db";
import { lastDays, parseUsdDay, type DayRates, type FxDesk } from "./desk";

const DAYS = 31;
const FRESH_MS = 30 * 60_000;
let cache: { until: number; desk: FxDesk } | undefined;
let loading: Promise<FxDesk> | undefined;
const missed = new Map<string, number>();

async function pull(tag: string) {
  if (process.env.VV_NO_OUTBOUND === "1") return null;
  for (const url of [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/usd.min.json`,
    `https://${tag}.currency-api.pages.dev/v1/currencies/usd.min.json`,
  ]) {
    try {
      const response = await fetch(url, { headers: { accept: "application/json", "user-agent": "vvvion.space" }, signal: AbortSignal.timeout(6_000) });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const text = await response.text();
      const row = text.length < 1_500_000 ? parseUsdDay(JSON.parse(text)) : null;
      if (row) return row;
    } catch { /* the second host has the same files */ }
  }
  return null;
}

async function build(): Promise<FxDesk> {
  const sql = await getSql();
  const wanted = lastDays(DAYS);
  const saved = await sql<{ day: string; rates: DayRates }>`select day::text as day, rates from fx_daily where day >= ${wanted[0]!}::date`;
  const known = new Map(saved.map((row) => [row.day, row.rates]));
  const keep = async (row: { day: string; rates: DayRates } | null) => {
    if (!row) return false;
    known.set(row.day, row.rates);
    await sql`insert into fx_daily (day, rates) values (${row.day}::date, ${JSON.stringify(row.rates)}::jsonb) on conflict (day) do nothing`;
    return true;
  };
  const latest = await pull("latest");
  await keep(latest);
  const last = latest?.day ?? wanted.at(-1)!;
  const queue = wanted.filter((day) => day < last && !known.has(day) && (missed.get(day) ?? 0) < Date.now()).reverse();
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let day = queue.shift(); day; day = queue.shift()) if (!await keep(await pull(day))) missed.set(day, Date.now() + 6 * 3_600_000);
  }));
  if (!known.size) throw new Error("Курсы сейчас не отвечают");
  const days = [...known].filter(([day]) => day >= wanted[0]!).sort(([a], [b]) => a.localeCompare(b)).map(([day, rates]) => ({ day, rates }));
  return { days };
}

export async function readFxDesk(): Promise<FxDesk> {
  if (cache && cache.until > Date.now()) return cache.desk;
  loading ??= build().then((desk) => {
    cache = { until: Date.now() + FRESH_MS, desk };
    return desk;
  }).finally(() => { loading = undefined; });
  // Yesterday's board at once is better than a spinner; the new one is ready next time.
  if (cache) { void loading.catch(() => undefined); return cache.desk; }
  return loading;
}
