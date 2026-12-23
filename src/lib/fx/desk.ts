/** Codes on the site's rates desk. The shorter FX_CODES list stays for the app and digests. */
export const DESK_CODES = ["USD", "EUR", "RUB", "KZT", "UZS", "KGS", "BYN", "CNY", "GBP", "TRY", "AED", "GEL"] as const;
export type DeskCode = (typeof DESK_CODES)[number];
export type DayRates = Partial<Record<DeskCode, number>>;
/** Units of each currency for one US dollar, one row per day, oldest first. */
export type FxDesk = { days: { day: string; rates: DayRates }[] };

export function isDeskCode(value: unknown): value is DeskCode {
  return typeof value === "string" && (DESK_CODES as readonly string[]).includes(value);
}

export function parseUsdDay(payload: unknown): { day: string; rates: DayRates } | null {
  const row = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
  const table = row?.usd && typeof row.usd === "object" ? row.usd as Record<string, unknown> : null;
  const day = typeof row?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : "";
  if (!table || !day) return null;
  const rates: DayRates = { USD: 1 };
  for (const code of DESK_CODES) {
    const value = Number(table[code.toLowerCase()]);
    if (code !== "USD" && Number.isFinite(value) && value > 0 && value < 1e9) rates[code] = value;
  }
  return Object.keys(rates).length > 3 ? { day, rates } : null;
}

/** How many `to` one `from` buys on that day. */
export function cross(rates: DayRates | undefined, from: DeskCode, to: DeskCode): number | null {
  const a = rates?.[from];
  const b = rates?.[to];
  return a && b ? b / a : null;
}

/** Percent change across the last `days` steps, or null without enough history. */
export function change(desk: FxDesk, from: DeskCode, to: DeskCode, days: number): number | null {
  const last = cross(desk.days.at(-1)?.rates, from, to);
  const before = desk.days.length > days ? cross(desk.days.at(-1 - days)?.rates, from, to) : null;
  return last && before ? (last / before - 1) * 100 : null;
}

export function series(desk: FxDesk, from: DeskCode, to: DeskCode, days: number): { at: number; value: number }[] {
  return desk.days.slice(-days - 1).flatMap(({ day, rates }) => {
    const value = cross(rates, from, to);
    return value ? [{ at: Date.parse(`${day}T00:00:00Z`), value }] : [];
  });
}

export function lastDays(count: number, now = Date.now()): string[] {
  return Array.from({ length: count }, (_, index) => new Date(now - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10));
}
