/** What the site, the app and the server agree on about sending later. */
export const LATER_MAX = 100;
export const LATER_DAYS = 365;
const SOONEST_MS = 20_000;

/** A chosen moment as an ISO string, or words about what is wrong with it. */
export function dueMoment(value: unknown, now = Date.now()): { at: string } | { error: string } {
  const at = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(at)) return { error: "Выберите дату и время" };
  if (at < now + SOONEST_MS) return { error: "Это время уже прошло. Выберите позже" };
  if (at > now + LATER_DAYS * 86_400_000) return { error: "Отложить можно не больше чем на год" };
  return { at: new Date(at).toISOString() };
}

export type LaterFile = { id: string; name: string; mime: string; size: number };
export type LaterMessage = { id: string; body: string; dueAt: string; problem: string | null; files: LaterFile[] };
/** Moments offered at once: in an hour, tonight, tomorrow morning, on Monday. Only the ones still ahead. */
export function laterHints(now = new Date()): { key: "hour" | "evening" | "tomorrow" | "monday"; at: Date }[] {
  const day = (shift: number, hour: number) => { const at = new Date(now); at.setDate(at.getDate() + shift); at.setHours(hour, 0, 0, 0); return at; };
  const hour = new Date(now.getTime() + 3_600_000); hour.setSeconds(0, 0);
  const monday = ((8 - now.getDay()) % 7) || 7;
  return [
    { key: "hour" as const, at: hour },
    ...(now.getHours() < 19 ? [{ key: "evening" as const, at: day(0, 20) }] : []),
    { key: "tomorrow" as const, at: day(1, 9) },
    ...(monday > 1 ? [{ key: "monday" as const, at: day(monday, 9) }] : []),
  ];
}
