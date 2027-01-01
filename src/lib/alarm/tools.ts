import { clockOf, daysWords, lengthWords, nextRing, SOUNDS, WEEKDAYS, type Alarm } from "./alarm.ts";

const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]) => ({ type: "function" as const, function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } });
export const ALARM_TOOLS = [
  tool("alarm_set", "Поставить или изменить будильник либо таймер на телефоне человека. Для будильника time — время на часах человека, ЧЧ:ММ; без days и date прозвонит один раз, ближайший раз. Для таймера вместо time укажи minutes и/или seconds. id — только чтобы изменить уже найденный через alarm_list.", {
    time: { type: "string", description: "07:30" }, days: { type: "array", items: { type: "string", enum: [...WEEKDAYS] }, description: "Дни повтора. Будни: mon–fri." }, date: { type: "string", description: "Дата одного звонка, 2027-01-05" },
    minutes: { type: "number" }, seconds: { type: "number" }, label: { type: "string", description: "Короткое название, если человек сказал, зачем" }, sound: { type: "string", enum: [...SOUNDS] }, id: { type: "string" },
  }, []),
  tool("alarm_list", "Будильники и таймеры человека.", {}, []),
  tool("alarm_off", "Выключить или удалить будильник либо таймер. Сначала возьми id через alarm_list.", { id: { type: "string" }, remove: { type: "boolean", description: "true — удалить совсем" } }, ["id"]),
];
/** The words of the model as a form of the alarm, or an error for the model. */
export function alarmAsk(args: Record<string, unknown>): Record<string, unknown> | { error: string } {
  const id = typeof args.id === "string" && args.id ? { id: args.id } : {};
  const common = { ...id, label: args.label, sound: args.sound, on: true };
  const length = Math.round((Number(args.minutes) || 0) * 60 + (Number(args.seconds) || 0));
  if (typeof args.time !== "string" || !args.time.trim()) return length > 0 ? { kind: "timer", seconds: length, ...common } : { error: "Укажи time для будильника или minutes для таймера" };
  const clock = /^(\d{1,2})[:.](\d{2})$/.exec(args.time.trim());
  if (!clock) return { error: "time нужно в виде ЧЧ:ММ" };
  const names = Array.isArray(args.days) ? args.days : [];
  const days = WEEKDAYS.reduce((sum, name, at) => (names.includes(name) ? sum | (1 << at) : sum), 0);
  return { kind: "alarm", hour: Number(clock[1]), minute: Number(clock[2]), days, day: args.date, ...common };
}
export function alarmWords(alarm: Alarm, now: Date, tz: string) {
  const next = nextRing(alarm, now, tz);
  return { id: alarm.id, kind: alarm.kind, ...(alarm.kind === "timer" ? { length: lengthWords(alarm.seconds) } : { time: clockOf(alarm), repeat: alarm.days ? daysWords(alarm.days) : "один раз", ...(alarm.days ? {} : { date: alarm.day }) }), ...(alarm.label ? { label: alarm.label } : {}), on: Boolean(next), ...(next ? { rings_at: next.toISOString() } : {}) };
}
