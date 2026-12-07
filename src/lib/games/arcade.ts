/** Practice scores and awards stay on this device; nothing here talks to the wallet. */
export const PRACTICE_IDS = ["garden", "blocks", "trivia", "slide"] as const;
export type PracticeId = (typeof PRACTICE_IDS)[number];
type GameCounts = Partial<Record<PracticeId, number>>;
export type PracticeProgress = {
  day: string;
  points: number;
  total: number;
  played: GameCounts;
  daily: GameCounts;
  best: GameCounts;
  sound: boolean;
};
export const ARCADE_KEY = "vvvion.arcade.practice.v1";
export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value)
    ? Math.max(0, Math.min(1_000_000, value))
    : 0;
}
function counts(value: unknown): GameCounts {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(PRACTICE_IDS.map((id) => [id, count(raw[id])]));
}
export function restorePractice(value: unknown, day = dayKey()): PracticeProgress {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    day,
    points: count(raw.points),
    total: count(raw.total),
    played: counts(raw.played),
    daily: counts(raw.day === day ? raw.daily : null),
    best: counts(raw.best),
    sound: raw.sound === true,
  };
}
export function dailyVariety(progress: PracticeProgress) {
  return PRACTICE_IDS.filter((id) => (progress.daily[id] || 0) > 0).length;
}
export function awardPractice(
  old: PracticeProgress,
  id: PracticeId,
  score: number,
  day = dayKey(),
): PracticeProgress {
  const progress = restorePractice(old, day);
  const today = progress.daily[id] || 0;
  const daily = { ...progress.daily, [id]: count(today + 1) };
  const mixed = today === 0 && dailyVariety({ ...progress, daily }) === 2;
  const third = Object.values(daily).reduce((sum, n) => sum + n, 0) === 3;
  return {
    ...progress,
    points: count(progress.points + (today === 0 ? 10 : 0) + (mixed ? 15 : 0) + (third ? 10 : 0)),
    total: count(progress.total + 1),
    played: { ...progress.played, [id]: count((progress.played[id] || 0) + 1) },
    best: { ...progress.best, [id]: Math.max(progress.best[id] || 0, count(score)) },
    daily,
  };
}
export function loadPractice(): PracticeProgress {
  try {
    return restorePractice(JSON.parse(localStorage.getItem(ARCADE_KEY) || "null"));
  } catch {
    return restorePractice(null);
  }
}
export function savePractice(progress: PracticeProgress) {
  try {
    localStorage.setItem(ARCADE_KEY, JSON.stringify(progress));
  } catch {
    // Still usable for this visit in private or storage-constrained browsers.
  }
}

export const GARDEN_WIDTH = 6;
const GARDEN_SIZE = GARDEN_WIDTH ** 2;
export const GARDEN_TURNS = 12;

export function gardenMatches(board: readonly number[]) {
  const hits = new Set<number>();
  const width = GARDEN_WIDTH;
  for (let row = 0; row < width; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const piece = board[i];
      if (piece == null || piece < 0) continue;
      for (const step of [1, width]) {
        if ((step === 1 ? col : row) > width - 3) continue;
        if (board[i + step] === piece && board[i + step * 2] === piece) {
          hits.add(i);
          hits.add(i + step);
          hits.add(i + step * 2);
        }
      }
    }
  }
  return hits;
}
export function swapGarden(board: readonly number[], first: number, second: number) {
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(second) ||
    first < 0 ||
    first >= GARDEN_SIZE ||
    second < 0 ||
    second >= GARDEN_SIZE
  )
    return null;
  const distance =
    Math.abs(Math.floor(first / GARDEN_WIDTH) - Math.floor(second / GARDEN_WIDTH)) +
    Math.abs((first % GARDEN_WIDTH) - (second % GARDEN_WIDTH));
  if (distance !== 1) return null;
  const swapped = board.slice();
  [swapped[first], swapped[second]] = [swapped[second], swapped[first]];
  return gardenMatches(swapped).size ? swapped : null;
}
export function gardenHasMove(board: readonly number[]) {
  return board.some((_, i) =>
    Boolean(swapGarden(board, i, i + 1) || swapGarden(board, i, i + GARDEN_WIDTH)),
  );
}
export function newGarden(random = Math.random): number[] {
  for (let attempt = 0; attempt < 12; attempt++) {
    const board: number[] = [];
    const width = GARDEN_WIDTH;
    for (let i = 0; i < GARDEN_SIZE; i++) {
      const choices = [0, 1, 2, 3, 4];
      const found = choices.filter(
        (c) =>
          !(i % width >= 2 && board[i - 1] === c && board[i - 2] === c) &&
          !(i >= width * 2 && board[i - width] === c && board[i - width * 2] === c),
      );
      board.push(found[Math.floor(random() * found.length)] ?? found[0]);
    }
    if (gardenHasMove(board)) return board;
  }
  // Fixed solvable board as a bounded fallback: swap cells 1 and 7.
  return [
    0, 1, 0, 2, 3, 4, 1, 0, 2, 3, 4, 0, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1,
    2, 3, 4, 0,
  ];
}
export function playGarden(
  board: readonly number[],
  first: number,
  second: number,
  random = Math.random,
) {
  let next = swapGarden(board, first, second);
  if (!next) return null;
  let score = 0;
  for (let combo = 1; combo <= 8; combo++) {
    const hits = gardenMatches(next);
    if (!hits.size) break;
    score += hits.size * combo;
    const width = GARDEN_WIDTH;
    for (let col = 0; col < width; col++) {
      let write = width - 1;
      for (let row = width - 1; row >= 0; row--) {
        if (!hits.has(row * width + col)) next[write-- * width + col] = next[row * width + col];
      }
      while (write >= 0) next[write-- * width + col] = Math.min(4, Math.floor(random() * 5));
    }
  }
  if (gardenMatches(next).size || !gardenHasMove(next)) next = newGarden(random);
  return { board: next, score };
}
