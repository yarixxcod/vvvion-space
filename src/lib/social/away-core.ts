/** "Delete my account if I do not come": how many months, as in Telegram. 0: never, and it is so until the person chooses. */
export const AWAY_MONTHS = [0, 3, 6, 12, 18] as const;
export type AwayMonths = (typeof AWAY_MONTHS)[number];
export type Away = { months: AwayMonths; /** The day it would happen if the person never came again. */ due: string | null; /** An administrator or the official account: it is never deleted by itself. */ kept?: boolean };

const DAY = 86_400_000;
export type AwayStep = "wait" | "reset" | "soon" | "last" | "erase";
/**
 * What to do about one account today. Nobody is deleted without two letters: a month and a week before.
 * The last one has to be a whole week old, so a server that was off for long deletes nobody at once.
 */
export function awayStep(due: number, now: number, warned: "soon" | "last" | null, warnedAt: number): AwayStep {
  const left = due - now;
  if (left > 31 * DAY) return warned ? "reset" : "wait";
  if (!warned) return "soon";
  if (warned === "soon") return left <= 8 * DAY && now - warnedAt >= DAY / 2 ? "last" : "wait";
  return left <= 0 && now - warnedAt >= 7 * DAY ? "erase" : "wait";
}
export function awayMonths(value: unknown): AwayMonths {
  const found = AWAY_MONTHS.find((item) => item === value);
  if (found === undefined) throw new Error("Выберите срок из списка");
  return found;
}
