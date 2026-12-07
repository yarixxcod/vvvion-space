export const SLIDE_SIDE = 4;
const SIZE = SLIDE_SIDE ** 2;
export const SLIDE_GOAL = Array.from({ length: SIZE }, (_, i) => (i + 1) % SIZE);

function neighbors(index: number): number[] {
  const x = index % SLIDE_SIDE;
  const y = Math.floor(index / SLIDE_SIDE);
  const result = [];
  if (x > 0) result.push(index - 1);
  if (x < SLIDE_SIDE - 1) result.push(index + 1);
  if (y > 0) result.push(index - SLIDE_SIDE);
  if (y < SLIDE_SIDE - 1) result.push(index + SLIDE_SIDE);
  return result;
}

export function slideTile(board: readonly number[], index: number): readonly number[] {
  const empty = board.indexOf(0);
  if (!neighbors(empty).includes(index)) return board;
  const next = [...board];
  [next[index], next[empty]] = [next[empty], next[index]];
  return next;
}
export function slideSolved(board: readonly number[]) {
  return board.length === SIZE && board.every((tile, i) => tile === SLIDE_GOAL[i]);
}
export function slideScore(moves: number) {
  return Math.max(1, 500 - moves * 2);
}
export function newSlidePuzzle(random: () => number = Math.random) {
  // A walk from the goal guarantees solvability. Avoid immediately undoing a move.
  let board: readonly number[] = SLIDE_GOAL;
  let previous = -1;
  for (let i = 0; i < 51; i++) {
    const empty = board.indexOf(0);
    const choices = neighbors(empty).filter((index) => index !== previous);
    board = slideTile(board, choices[Math.floor(random() * choices.length)]);
    previous = empty;
  }
  return board;
}
