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
