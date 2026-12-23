export const COLS = 8;
export const ROWS = 14;
const SHAPES = [
  [[1, 1, 1, 1]],
  [
    [1, 1],
    [1, 1],
  ],
  [
    [0, 1, 0],
    [1, 1, 1],
  ],
  [
    [1, 0],
    [1, 0],
    [1, 1],
  ],
  [
    [0, 1],
    [0, 1],
    [1, 1],
  ],
  [
    [0, 1, 1],
    [1, 1, 0],
  ],
  [
    [1, 1, 0],
    [0, 1, 1],
  ],
];
type Piece = { kind: number; shape: number[][]; x: number; y: number };
export type Blocks = {
  board: number[][];
  piece: Piece;
  bag: number[];
  score: number;
  lines: number;
  over: boolean;
};
export type BlockMove = "left" | "right" | "rotate" | "down" | "drop";
type Random = () => number;
const row = () => Array<number>(COLS).fill(0);

function draw(bag: number[], random: Random) {
  if (bag.length === 0) {
    bag = SHAPES.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  const [kind, ...rest] = bag;
  const shape = SHAPES[kind];
  return { piece: { kind, shape, x: Math.floor((COLS - shape[0].length) / 2), y: 0 }, bag: rest };
}

function fits(board: number[][], piece: Piece) {
  return piece.shape.every((line, y) =>
    line.every((cell, x) => {
      if (!cell) return true;
      const col = piece.x + x;
      const r = piece.y + y;
      return col >= 0 && col < COLS && r >= 0 && r < ROWS && board[r][col] === 0;
    }),
  );
}

export function newBlocks(random: Random = Math.random): Blocks {
  return {
    board: Array.from({ length: ROWS }, row),
    ...draw([], random),
    score: 0,
    lines: 0,
    over: false,
  };
}

export function blockView(state: Blocks) {
  const board = state.board.map((line) => [...line]);
  if (!state.over) paint(board, state.piece);
  return board;
}

function paint(board: number[][], piece: Piece) {
  piece.shape.forEach((line, y) =>
    line.forEach((cell, x) => {
      if (cell) board[piece.y + y][piece.x + x] = piece.kind + 1;
    }),
  );
}

export function stepBlocks(state: Blocks, move: BlockMove, random: Random = Math.random): Blocks {
  if (state.over) return state;
  const { board, piece } = state;
  if (move === "left" || move === "right") {
    const next = { ...piece, x: piece.x + (move === "left" ? -1 : 1) };
    return fits(board, next) ? { ...state, piece: next } : state;
  }
  if (move === "rotate") {
    const shape = piece.shape[0].map((_, x) => piece.shape.map((line) => line[x]).reverse());
    for (const [dx, dy] of [
      [0, 0],
      [-1, 0],
      [1, 0],
      [-2, 0],
      [2, 0],
      [0, -1],
      [0, -2],
    ]) {
      const next = { ...piece, shape, x: piece.x + dx, y: piece.y + dy };
      if (fits(board, next)) return { ...state, piece: next };
    }
    return state;
  }
  let landing = piece;
  while (fits(board, { ...landing, y: landing.y + 1 })) {
    landing = { ...landing, y: landing.y + 1 };
    if (move === "down") return { ...state, piece: landing };
  }
  const locked = board.map((line) => [...line]);
  paint(locked, landing);
  const remaining = locked.filter((line) => !line.every(Boolean));
  const cleared = ROWS - remaining.length;
  const nextBoard = [...Array.from({ length: cleared }, row), ...remaining];
  const next = draw(state.bag, random);
  return {
    ...next,
    board: nextBoard,
    score: state.score + ([0, 100, 300, 500, 800][cleared] ?? 800),
    lines: state.lines + cleared,
    over: !fits(nextBoard, next.piece),
  };
}

/** Where the piece would land, and the kind that comes next (null: the bag is not drawn yet). */
export function blockHints(state: Blocks): { ghost: number[]; next: number[][] | null } {
  let y = state.piece.y;
  while (fits(state.board, { ...state.piece, y: y + 1 })) y++;
  const ghost = state.over ? [] : state.piece.shape.flatMap((line, dy) => line.flatMap((on, dx) => (on ? [(y + dy) * COLS + state.piece.x + dx] : [])));
  return { ghost, next: state.bag.length ? SHAPES[state.bag[0]!]! : null };
}
