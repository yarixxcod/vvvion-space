export type JobName = "calendar" | "payments" | "payments-full" | "daily" | "seal" | "pet";
export type Job = { name: JobName; everyMs: number } | { name: JobName; utcHour: number };

const MINUTE = 60_000;
const DAY = 86_400_000;

/** 03:00 UTC is 08:00 in Almaty. */
export const JOBS: readonly Job[] = [
  { name: "calendar", everyMs: MINUTE },
  { name: "payments", everyMs: 10 * MINUTE },
  { name: "payments-full", utcHour: 3 },
  { name: "daily", utcHour: 3 },
  { name: "seal", everyMs: 5 * MINUTE },
  // 18:00 in Moscow, 20:00 in Almaty.
  { name: "pet", utcHour: 15 },
];

/** A job is due when its last start is older than this moment. A missed daily hour is caught up later, once. */
export function dueSince(job: Job, now: Date): Date {
  // The tick is never exact to the millisecond; without the slack every second one would be skipped.
  if ("everyMs" in job) return new Date(now.getTime() - job.everyMs + 5_000);
  const today = Math.floor(now.getTime() / DAY) * DAY + job.utcHour * 60 * MINUTE;
  return new Date(today <= now.getTime() ? today : today - DAY);
}

export type JobRow = { name: string; finished_at: Date | string | null; failed: boolean };

/** Judged by the minute job: if it is silent for five minutes, the timers have stopped. */
export function jobsHealth(rows: readonly JobRow[], enabled: boolean, now: number): { state: "ok" | "slow" | "down" | "off"; at: string | null } {
  const last = rows.find((row) => row.name === "calendar")?.finished_at;
  const at = last ? new Date(last) : null;
  const shown = at ? at.toISOString() : null;
  if (!enabled) return { state: "off", at: shown };
  if (!at || now - at.getTime() > 5 * MINUTE) return { state: "down", at: shown };
  return { state: rows.some((row) => row.failed) ? "slow" : "ok", at: shown };
}
