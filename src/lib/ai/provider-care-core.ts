export type ProviderHours = { hour: number; accepted: number; errors: Record<string, number> };
export type CareRules = { pauseHours: number; removeDays: number };
export type CareVerdict = "ok" | "pause" | "remove";

const HOUR = 3_600_000;
/** 400/413/422 come from our request, 429 is a limit rather than a breakdown. */
const BREAKDOWN = /^(?:401|402|403|404|408|5\d\d|network|timeout|stream|empty)$/;

/** Decide from hourly counters. A single real answer clears the record. */
export function judgeProvider(rows: readonly ProviderHours[], rules: CareRules, now: number): { verdict: CareVerdict; reason: string; failures: number } {
  const counts = new Map<string, number>();
  const failedHours: number[] = [];
  let lastGood = -Infinity;
  for (const row of rows) {
    const inStream = (row.errors.stream ?? 0) + (row.errors.empty ?? 0);
    if (row.accepted > inStream) lastGood = Math.max(lastGood, row.hour);
  }
  let failures = 0;
  for (const row of rows) {
    if (row.hour <= lastGood) continue;
    let broken = 0;
    for (const [code, count] of Object.entries(row.errors)) {
      if (!BREAKDOWN.test(code)) continue;
      broken += count;
      counts.set(code, (counts.get(code) ?? 0) + count);
    }
    if (broken) failedHours.push(row.hour);
    failures += broken;
  }
  const reason = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  if (!failedHours.length) return { verdict: "ok", reason, failures };
  const span = now - Math.min(...failedHours);
  const days = new Set(failedHours.map((hour) => Math.floor(hour / (24 * HOUR)))).size;
  // A quiet provider with a couple of old errors is not a dead one.
  if (span >= rules.removeDays * 24 * HOUR && failures >= 10 && days >= Math.min(3, rules.removeDays)) return { verdict: "remove", reason, failures };
  if (span >= rules.pauseHours * HOUR && failures >= 5 && failedHours.length >= Math.min(3, rules.pauseHours)) return { verdict: "pause", reason, failures };
  return { verdict: "ok", reason, failures };
}
