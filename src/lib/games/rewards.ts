import type { RunGame } from "./run.ts";

/** Everything the arena pays, in Vubli. The page and the server read the same numbers. */
export const DAY_CAP = 160;
type Prize = { cap: number; tiers: readonly (readonly [score: number, pay: number])[]; winOnly?: boolean };
export const PRIZES: Record<RunGame, Prize> = {
  snake: { cap: 40, tiers: [[5, 2], [12, 5], [20, 9], [32, 15]] },
  mine: { cap: 40, tiers: [[71, 8]], winOnly: true },
  tiles: { cap: 40, tiers: [[2000, 2], [5000, 5], [10000, 9], [20000, 15]] },
  garden: { cap: 30, tiers: [[80, 2], [130, 5], [200, 9]] },
  blocks: { cap: 40, tiers: [[400, 2], [1200, 5], [3000, 9], [7000, 15]] },
  slide: { cap: 30, tiers: [[1, 6]], winOnly: true },
};
export function runPrize(game: RunGame, score: number, won: boolean): number {
  const prize = PRIZES[game];
  if (prize.winOnly && !won) return 0;
  return prize.tiers.reduce((best, [need, pay]) => (score >= need ? pay : best), 0);
}
/** The next step to aim for, or null at the top. */
export function nextTier(game: RunGame, score: number) {
  const tier = PRIZES[game].tiers.find(([need]) => score < need);
  return tier ? { score: tier[0], pay: tier[1] } : null;
}

/** The day's shared round. The goal is worth 100 points; the league adds up the best run of each day. */
export const DAILY_GOALS = { tiles: 8000, garden: 160, blocks: 3000, snake: 25 } as const;
export type DailyGame = keyof typeof DAILY_GOALS;
export const DAILY_GAMES = Object.keys(DAILY_GOALS) as DailyGame[];
export const DAILY_TRIES = 3;
export function dailyPoints(game: DailyGame, score: number): number {
  const part = Math.max(0, score) / DAILY_GOALS[game];
  // Past the goal every point is harder, so one lucky day does not decide the week.
  return Math.round(part <= 1 ? part * 100 : 100 + Math.min(50, (part - 1) * 25));
}

/** A round counts for a quest once it was really played: about half the way to the first prize. */
export const QUEST_MIN: Record<RunGame, number> = { tiles: 500, blocks: 150, garden: 30, snake: 3, mine: 20, slide: 1 };

export const QUESTS = [
  { id: "daily", goal: 1, pay: 5 },
  { id: "variety", goal: 2, pay: 5 },
  { id: "points", goal: 60, pay: 10 },
] as const;
export type QuestId = (typeof QUESTS)[number]["id"];

export const STREAK_PAYS = [3, 3, 5, 5, 8, 8, 20] as const;
export const FREEZE_MAX = 2;
export const streakPay = (days: number) => STREAK_PAYS[(Math.max(1, days) - 1) % 7]!;
export type Streak = { days: number; best: number; freezes: number; lastDay: string | null };

export const DAY_MS = 86_400_000;
export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
/** Monday of the week, UTC. */
export function weekStart(day: string): string {
  const n = dayNumber(day);
  return dayKey((n - ((n + 3) % 7)) * DAY_MS);
}
export const shiftDay = (day: string, by: number) => dayKey((dayNumber(day) + by) * DAY_MS);

/** A missed day spends a freeze; every seventh day gives one back. */
export function extendStreak(old: Streak, today: string): Streak {
  if (old.lastDay && old.lastDay >= today) return old;
  const missed = old.lastDay ? dayNumber(today) - dayNumber(old.lastDay) - 1 : 0;
  const alive = Boolean(old.lastDay) && missed <= old.freezes;
  const days = alive ? old.days + 1 : 1;
  const left = alive ? old.freezes - missed : old.freezes;
  return { days, best: Math.max(old.best, days), freezes: Math.min(FREEZE_MAX, left + (days % 7 === 0 ? 1 : 0)), lastDay: today };
}
/** What to show before today's run: a streak nothing can save any more is zero. */
export function liveStreak(old: Streak, today: string): Streak {
  if (!old.lastDay || old.lastDay >= today) return old;
  return dayNumber(today) - dayNumber(old.lastDay) - 1 <= old.freezes ? old : { ...old, days: 0 };
}

/** Last week's league: first three places and the rest of the top ten. */
export const LEAGUE_PAYS = [300, 200, 100, 40, 40, 40, 40, 40, 40, 40] as const;
export const LEAGUE_MIN_PLAYERS = 3;
export const leaguePay = (place: number) => LEAGUE_PAYS[place - 1] ?? 0;
