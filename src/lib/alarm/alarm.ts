import { shiftCivil, utcFromWall, validTz, wallOf, DEFAULT_TZ } from "../calendar/time.ts";

/** An alarm clock or a timer. The app counts the same moments in alarm/Alarms.kt. */
export type Alarm = {
  id: string; kind: "alarm" | "timer"; hour: number; minute: number; /** Bits from Monday (1) to Sunday (64); 0: once. */ days: number; /** The day of an alarm that rings once. */ day: string | null;
  seconds: number; /** When the timer is over; null while it does not run. */ endsAt: string | null; label: string; sound: AlarmSound; buzz: boolean; /** The volume grows slowly. */ rising: boolean; /** Minutes of "later". */ snooze: number; on: boolean;
};
export const SOUNDS = ["dawn", "bell", "pulse", "birds"] as const;
export type AlarmSound = (typeof SOUNDS)[number];
export const ALARMS_MAX = 50;
export const TIMER_MAX = 24 * 3_600;
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const ALARM_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const pad = (n: number) => String(n).padStart(2, "0");
export const clockOf = (row: { hour: number; minute: number }) => `${pad(row.hour)}:${pad(row.minute)}`;
const dateOf = (day: { year: number; month: number; day: number }) => `${day.year}-${pad(day.month)}-${pad(day.day)}`;

/** The day an alarm that rings once belongs to: today if the time is still ahead, otherwise tomorrow. */
export function onceDay(hour: number, minute: number, now: Date, tz: string): string {
  const wall = wallOf(now, tz);
  return dateOf(wall.hour * 60 + wall.minute < hour * 60 + minute ? wall : shiftCivil(wall.year, wall.month, wall.day, 1));
}
/** The next moment it rings, or null. */
export function nextRing(alarm: Pick<Alarm, "kind" | "hour" | "minute" | "days" | "day" | "endsAt" | "on">, now: Date, tz: string): Date | null {
  if (!alarm.on) return null;
  if (alarm.kind === "timer") { const at = alarm.endsAt ? new Date(alarm.endsAt) : null; return at && at > now ? at : null; }
  const zone = validTz(tz) ? tz : DEFAULT_TZ;
  if (!alarm.days) { const [y, m, d] = (alarm.day ?? "").split("-").map(Number); if (!y || !m || !d) return null; const at = utcFromWall(y, m, d, alarm.hour, alarm.minute, zone); return at > now ? at : null; }
  const wall = wallOf(now, zone);
  for (let step = 0; step < 8; step += 1) {
    const day = shiftCivil(wall.year, wall.month, wall.day, step), weekday = (wall.weekday + step) % 7; // Sunday is 0
    if (!(alarm.days & (1 << ((weekday + 6) % 7)))) continue;
    const at = utcFromWall(day.year, day.month, day.day, alarm.hour, alarm.minute, zone);
    if (at > now) return at;
  }
  return null;
}

const DAY_WORDS = ["по понедельникам", "по вторникам", "по средам", "по четвергам", "по пятницам", "по субботам", "по воскресеньям"];
export const daysWords = (days: number) => days === 127 ? "каждый день" : days === 31 ? "по будням" : days === 96 ? "по выходным" : DAY_WORDS.filter((_, at) => days & (1 << at)).join(", ");
export const lengthWords = (seconds: number) => [[Math.floor(seconds / 3600), "ч"], [Math.floor((seconds % 3600) / 60), "мин"], [seconds % 60, "с"]].filter(([n]) => n).map(([n, unit]) => `${n} ${unit}`).join(" ") || "0 с";

/** What a person or the assistant asked to save, made whole; an error in words otherwise. */
export function cleanAlarm(input: unknown, now: Date, tz: string): Omit<Alarm, "id"> | { error: string } {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const zone = validTz(tz) ? tz : DEFAULT_TZ;
  const label = typeof row.label === "string" ? row.label.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const sound = (SOUNDS as readonly unknown[]).includes(row.sound) ? row.sound as AlarmSound : "dawn";
  const snooze = Math.round(Number(row.snooze));
  const common = { label, sound, buzz: row.buzz !== false, rising: row.rising !== false, snooze: snooze >= 1 && snooze <= 30 ? snooze : 10, on: row.on !== false };
  if (row.kind === "timer") {
    const seconds = Math.round(Number(row.seconds));
    if (!(seconds >= 1 && seconds <= TIMER_MAX)) return { error: "Таймер ставится на срок от секунды до суток" };
    // A phone that was without a network sends a timer that has been running already.
    const own = typeof row.endsAt === "string" ? Date.parse(row.endsAt) : NaN, ends = own > now.getTime() && own <= now.getTime() + seconds * 1_000 + 5_000 ? own : now.getTime() + seconds * 1_000;
    return { kind: "timer", hour: 0, minute: 0, days: 0, day: null, seconds, endsAt: common.on ? new Date(ends).toISOString() : null, ...common };
  }
  const hour = Number(row.hour), minute = Number(row.minute), days = Number(row.days ?? 0);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return { error: "Укажите время будильника" };
  if (!Number.isInteger(days) || days < 0 || days > 127) return { error: "Дни повтора указаны неверно" };
  let day: string | null = null;
  if (!days) {
    day = typeof row.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.day) ? row.day : null;
    // A past day is not kept: an alarm turned on again rings at the next such hour.
    if (!day || !nextRing({ kind: "alarm", hour, minute, days: 0, day, endsAt: null, on: true }, now, zone)) day = onceDay(hour, minute, now, zone);
  }
  return { kind: "alarm", hour, minute, days, day, seconds: 0, endsAt: null, ...common };
}
