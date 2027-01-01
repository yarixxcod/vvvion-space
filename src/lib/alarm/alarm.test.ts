import assert from "node:assert/strict";
import test from "node:test";
import { cleanAlarm, daysWords, lengthWords, nextRing, onceDay, type Alarm } from "./alarm.ts";
import { alarmAsk } from "./tools.ts";
import { directAct } from "../ai/tasks/intent.ts";

const TZ = "Asia/Almaty", now = new Date("2026-12-31T19:00:00Z"); // Friday, 1 January 2027, 00:00 in Almaty
const made = (input: Record<string, unknown>, at = now) => { const row = cleanAlarm(input, at, TZ); assert.ok(!("error" in row)); return row as Omit<Alarm, "id">; };

test("an alarm that rings once takes the nearest such hour", () => {
  assert.equal(onceDay(7, 30, now, TZ), "2027-01-01");
  const row = made({ kind: "alarm", hour: 7, minute: 30 });
  assert.equal(nextRing(row, now, TZ)?.toISOString(), "2027-01-01T02:30:00.000Z");
  assert.equal(made({ kind: "alarm", hour: 7, minute: 30 }, new Date("2027-01-01T02:30:00Z")).day, "2027-01-02");
  // Turned on again after it has rung: the old day is over.
  assert.equal(made({ ...row, day: "2026-12-20" }).day, "2027-01-01");
  assert.equal(nextRing({ ...row, on: false }, now, TZ), null);
});
test("repeats follow the days of the week", () => {
  const week = made({ kind: "alarm", hour: 6, minute: 0, days: 31 });
  assert.equal(week.day, null);
  assert.equal(nextRing(week, now, TZ)?.toISOString(), "2027-01-01T01:00:00.000Z");
  assert.equal(nextRing(week, new Date("2027-01-01T01:00:00Z"), TZ)?.toISOString(), "2027-01-04T01:00:00.000Z");
  assert.equal(nextRing(made({ kind: "alarm", hour: 0, minute: 0, days: 16 }), now, TZ)?.toISOString(), "2027-01-07T19:00:00.000Z");
  assert.equal(daysWords(31), "по будням"); assert.equal(daysWords(5), "по понедельникам, по средам");
});
test("a timer knows its end, and nonsense is refused", () => {
  assert.equal(made({ kind: "timer", seconds: 600 }).endsAt, "2026-12-31T19:10:00.000Z");
  for (const bad of [{ kind: "timer", seconds: 0 }, { kind: "timer", seconds: 90_000 }, { kind: "alarm", hour: 24, minute: 0 }, { kind: "alarm" }, null]) assert.ok("error" in cleanAlarm(bad, now, TZ));
  assert.equal(lengthWords(3_725), "1 ч 2 мин 5 с");
});
test("the assistant understands plain orders", () => {
  assert.deepEqual(alarmAsk({ time: "07:30", days: ["mon", "fri"] }), { kind: "alarm", hour: 7, minute: 30, days: 17, day: undefined, label: undefined, sound: undefined, on: true });
  assert.equal((alarmAsk({ minutes: 1.5 }) as { seconds: number }).seconds, 90);
  assert.ok("error" in alarmAsk({})); assert.ok("error" in alarmAsk({ time: "завтра" }));
  for (const text of ["Поставь будильник на 7 утра", "разбуди меня завтра в 6:30", "таймер на 10 минут", "Поставь таймер на 5 минут", "удали все будильники", "set an alarm for 8", "пожалуйста, заведи мне будильник на 9 по будням"]) assert.equal(directAct(text), true, text);
  for (const text of ["что такое будильник", "как сделать таймер на javascript", "Почему будильник не сработал", "напиши код таймера", "купил новый будильник вчера"]) assert.equal(directAct(text), false, text);
});

test("a timer that has been running on a phone without a network is not started anew", () => {
  const now = new Date("2027-01-01T10:00:00.000Z"), ends = "2027-01-01T10:02:00.000Z";
  const made = (endsAt: string) => cleanAlarm({ kind: "timer", seconds: 300, endsAt }, now, "Asia/Almaty") as { endsAt: string };
  assert.equal(made(ends).endsAt, ends);
  for (const wrong of ["2027-01-01T09:00:00.000Z", "2027-01-01T11:00:00.000Z", "x"]) assert.equal(made(wrong).endsAt, "2027-01-01T10:05:00.000Z");
});
