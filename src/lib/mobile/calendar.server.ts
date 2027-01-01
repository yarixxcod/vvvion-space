import { mobileError } from "./http.server";

const EVENT = /^[A-Za-z0-9_-]{1,64}$/;
/** What the calendar says no to, it says in words a person reads. */
function good<T extends object>(result: T): Exclude<T, { error: unknown }> {
  const error = (result as { error?: unknown }).error;
  if (typeof error !== "string") return result as Exclude<T, { error: unknown }>;
  return error === "NOT_FOUND" ? mobileError(404, "Событие не найдено") : mobileError(400, error === "Для повтора нужен scope" ? "Выберите, какие повторы менять" : error);
}
const idOf = (value: unknown) => (typeof value === "string" && EVENT.test(value) ? value : mobileError(404, "Событие не найдено"));

/** The calendar of the app: the months it shows, one event with its reminders, free hours of a day, a search. */
export async function calendarFor(userId: string, query: URLSearchParams) {
  if (query.get("what") === "alarms") return (await import("@/lib/alarm/alarm.server")).alarmsOf(userId);
  const store = await import("@/lib/calendar/sql.server");
  const id = query.get("event"), words = (query.get("q") ?? "").trim(), from = query.get("from") ?? "", to = query.get("to") ?? "";
  if (id !== null) return { event: good(await store.getEvent(userId, idOf(id))) };
  if (words) return { events: await store.searchEvents(userId, words) };
  if (query.get("free") === "1") {
    const minutes = Number(query.get("minutes") ?? 60);
    return good(await store.freeSlots(userId, from, to, Number.isInteger(minutes) && minutes >= 15 && minutes <= 1_440 ? minutes : 60, query.get("tz") ?? undefined));
  }
  const [desk, listed] = await Promise.all([store.readDesk(userId), store.listOccurrences(userId, from, to)]);
  return { prefs: { reminder: desk.prefs?.default_reminder_min ?? 15, week: desk.prefs?.week_starts ?? 1 }, calendars: desk.calendars.map(({ id: own, name, color, is_default }) => ({ id: own, name, color, main: is_default })), events: good(listed).events };
}

export async function calendarAct(userId: string, body: Record<string, unknown>) {
  if (typeof body.action === "string" && body.action.startsWith("alarm-")) {
    const { alarmAct, AlarmError } = await import("@/lib/alarm/alarm.server");
    return alarmAct(userId, body, body.quiet !== true).catch((error) => error instanceof AlarmError ? mobileError(400, error.message) : Promise.reject(error));
  }
  const store = await import("@/lib/calendar/sql.server");
  switch (body.action) {
    case "create": return good(await store.createEvent(userId, body));
    case "update": return good(await store.patchEvent(userId, idOf(body.id), body));
    case "remove": return good(await store.removeEvent(userId, idOf(body.id), body));
    case "prefs": await good(await store.savePrefs(userId, body)); return { ok: true };
    // "Завтра в 15 стоматолог" as a draft: nothing is written until the person agrees.
    case "parse": {
      const phrase = typeof body.phrase === "string" ? body.phrase.trim().slice(0, 300) : "";
      if (!phrase) return mobileError(400, "Напишите, что запланировать");
      const { parseEventPhrase } = await import("@/lib/calendar/parse-nl");
      const { validTz, DEFAULT_TZ } = await import("@/lib/calendar/time");
      return parseEventPhrase(phrase, new Date(), typeof body.tz === "string" && validTz(body.tz) ? body.tz : DEFAULT_TZ);
    }
    default: return mobileError(400, "Действие не найдено");
  }
}
