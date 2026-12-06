import { shiftCivil, utcFromWall, validTz, wallOf } from "../calendar/time.ts";

type DigestTime = { minute: number; tz: string };
export type DigestCommand =
  | { action: "status" | "off" | "help" }
  | { action: "on"; minute: number; tz?: string; weather: boolean };

export function digestCommand(raw: string): DigestCommand {
  const parts = raw.trim().split(/\s+/);
  const action = parts.shift()?.toLowerCase();
  if (!action || (action === "status" && !parts.length)) return { action: "status" };
  if (action === "off" && !parts.length) return { action: "off" };
  if (action !== "on") return { action: "help" };
  const weather = parts.at(-1)?.toLowerCase() === "weather";
  if (weather) parts.pop();
  const [time = "08:00", tz] = parts;
  const match = /^(\d\d):(\d\d)$/.exec(time);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || parts.length > 2 || (tz && !validTz(tz))) {
    return { action: "help" };
  }
  return { action: "on", minute: 60 * Number(match[1]) + Number(match[2]), tz, weather };
}

export function digestClock(minute: number) {
  return [Math.floor(minute / 60), minute % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function digestSlot(now: Date, { minute, tz }: DigestTime) {
  const local = wallOf(now, tz);
  const toDate = (d: Pick<typeof local, "year" | "month" | "day">, hour: number, mins: number) =>
    utcFromWall(d.year, d.month, d.day, hour, mins, tz);
  const hour = Math.floor(minute / 60);
  const mins = minute % 60;
  const tomorrow = shiftCivil(local.year, local.month, local.day, 1);
  const expected = toDate(local, hour, mins);
  return {
    localDay: [local.year, local.month, local.day].map((n) => String(n).padStart(2, "0")).join("-"),
    first: expected > now ? expected : toDate(tomorrow, hour, mins),
    dayStart: toDate(local, 0, 0),
    dayEnd: toDate(tomorrow, 0, 0),
    // Discard overdue runs after four hours. Do not backfill old digests.
    ready: expected <= now && now.getTime() - expected.getTime() <= 4 * 3_600_000,
  };
}
