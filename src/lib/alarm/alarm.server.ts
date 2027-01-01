import { getSql } from "@/lib/db";
import { validTz, DEFAULT_TZ } from "@/lib/calendar/time";
import { ALARM_ID, ALARMS_MAX, cleanAlarm, type Alarm } from "./alarm";

/** The first version of the app that rings by itself. */
const RINGS = "4.26.0";
const COLUMNS = `id::text as id, kind, hour, minute, days, day::text as day, seconds, to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "endsAt", label, sound, buzz, rising, snooze, active as "on"`;
export class AlarmError extends Error {}

export async function zoneOf(userId: string, asked?: unknown): Promise<string> {
  if (typeof asked === "string" && validTz(asked)) return asked;
  const sql = await getSql();
  const [row] = await sql<{ tz: string | null }>`select time_zone as tz from push_settings where user_id = ${userId}`;
  return row?.tz && validTz(row.tz) ? row.tz : DEFAULT_TZ;
}
export async function alarmsOf(userId: string): Promise<{ alarms: Alarm[]; /** The app on a phone will ring. */ phone: boolean }> {
  const sql = await getSql();
  const [alarms, tokens] = await Promise.all([
    sql.query<Alarm>(`select ${COLUMNS} from alarms where user_id = $1 order by kind, hour, minute, created_at`, [userId]),
    sql<{ version: string | null }>`select app_version as version from push_tokens where user_id = ${userId}`,
  ]);
  const { appAtLeast } = await import("@/lib/social/push-policy");
  return { alarms, phone: tokens.some((row) => appAtLeast(row.version, RINGS)) };
}
export async function saveAlarm(userId: string, body: Record<string, unknown>): Promise<Alarm> {
  const zone = await zoneOf(userId, body.tz), made = cleanAlarm(body, new Date(), zone);
  if ("error" in made) throw new AlarmError(made.error);
  const id = typeof body.id === "string" && ALARM_ID.test(body.id) ? body.id : crypto.randomUUID();
  const sql = await getSql();
  const [count] = await sql<{ n: number }>`select count(*)::int as n from alarms where user_id = ${userId} and id <> ${id}::uuid`;
  if (Number(count?.n) >= ALARMS_MAX) throw new AlarmError(`Можно держать до ${ALARMS_MAX} будильников и таймеров. Удалите лишние`);
  const [row] = await sql.query<Alarm>(`insert into alarms (id, user_id, kind, hour, minute, days, day, seconds, ends_at, label, sound, buzz, rising, snooze, active)
    values ($1::uuid, $2, $3, $4, $5, $6, $7::date, $8, $9::timestamptz, $10, $11, $12, $13, $14, $15)
    on conflict (id) do update set kind = excluded.kind, hour = excluded.hour, minute = excluded.minute, days = excluded.days, day = excluded.day, seconds = excluded.seconds, ends_at = excluded.ends_at, label = excluded.label,
      sound = excluded.sound, buzz = excluded.buzz, rising = excluded.rising, snooze = excluded.snooze, active = excluded.active, updated_at = now() where alarms.user_id = excluded.user_id returning ${COLUMNS}`,
  [id, userId, made.kind, made.hour, made.minute, made.days, made.day, made.seconds, made.endsAt, made.label, made.sound, made.buzz, made.rising, made.snooze, made.on]);
  if (!row) throw new AlarmError("Будильник не найден");
  return row;
}
export async function dropAlarm(userId: string, id: unknown): Promise<boolean> {
  if (typeof id !== "string" || !ALARM_ID.test(id)) throw new AlarmError("Будильник не найден");
  const sql = await getSql();
  return (await sql`delete from alarms where id = ${id}::uuid and user_id = ${userId} returning id`).length > 0;
}
/** It has rung, or was stopped: one that rings once goes off, a timer stands still. `at` guards a newer change. */
export async function quietAlarm(userId: string, id: unknown): Promise<void> {
  if (typeof id !== "string" || !ALARM_ID.test(id)) throw new AlarmError("Будильник не найден");
  const sql = await getSql();
  await sql`update alarms set active = false, ends_at = null, updated_at = now() where id = ${id}::uuid and user_id = ${userId} and (kind = 'timer' or days = 0)`;
}
/** The phones read the list again. */
export async function tellPhones(userId: string): Promise<void> { await (await import("@/lib/social/push.server")).pushAlarms(userId, RINGS).catch(() => undefined); }

export async function alarmAct(userId: string, body: Record<string, unknown>, tell = true): Promise<{ alarms: Alarm[]; phone: boolean }> {
  if (body.action === "alarm-save") await saveAlarm(userId, body);
  else if (body.action === "alarm-drop") await dropAlarm(userId, body.id);
  else if (body.action === "alarm-quiet") await quietAlarm(userId, body.id);
  else throw new AlarmError("Действие не найдено");
  if (tell) void tellPhones(userId);
  return alarmsOf(userId);
}
