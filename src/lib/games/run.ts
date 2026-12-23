import { GARDEN_TURNS, newGarden, playGarden } from "./garden.ts";
import { newBlocks, stepBlocks, type BlockMove, type Blocks } from "./block-drop.ts";
import { blankField, layMines, mineWon, revealMine, toggleFlag, type MineCell } from "./mine.ts";
import { moveTiles, spawnTile, tilesOver, type MoveDirection } from "./puzzles.ts";
import { newSlidePuzzle, slideScore, slideSolved, slideTile } from "./slide-puzzle.ts";
import { freshSnake, tickSnake, type Dir, type SnakeState } from "./snake.ts";

/** Games whose rounds the server can play back move by move. */
export const RUN_GAMES = ["snake", "mine", "tiles", "garden", "blocks", "slide"] as const;
export type RunGame = (typeof RUN_GAMES)[number];
export const isRunGame = (value: unknown): value is RunGame => (RUN_GAMES as readonly unknown[]).includes(value);

export const MINE_WIDTH = 9;
export const MINES = 10;

export type RunState = {
  snake: SnakeState;
  mine: { cells: MineCell[]; armed: boolean; boom: boolean };
  tiles: { board: number[]; score: number };
  garden: { board: number[]; score: number; moves: number };
  blocks: Blocks;
  slide: { board: readonly number[]; moves: number };
};

/** mulberry32: the same seed gives the same round in the browser and on the server. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

type Rules<S> = {
  /** Characters per move in the log. */
  width: number;
  /** The quickest honest pace, ms per move. */
  pace: number;
  limit: number;
  start(random: () => number): S;
  /** Null: the move is impossible or changes nothing, so it is never logged. */
  play(state: S, move: string, random: () => number): S | null;
  score(state: S): number;
  over(state: S): boolean;
  won(state: S): boolean;
};

const WAYS: Record<string, MoveDirection & Dir> = { u: "up", d: "down", l: "left", r: "right" };
const DROPS: Record<string, BlockMove> = { l: "left", r: "right", t: "rotate", d: "down", p: "drop" };
const cell = (text: string, size: number) => (/^\d\d$/.test(text) && Number(text) < size ? Number(text) : -1);

const RULES: { [G in RunGame]: Rules<RunState[G]> } = {
  snake: {
    width: 1, pace: 80, limit: 20_000,
    start: (random) => freshSnake(13, 13, random),
    play: (state, move, random) => (WAYS[move] && !state.dead ? tickSnake(state, WAYS[move], random) : null),
    score: (state) => state.apples,
    over: (state) => state.dead,
    won: () => false,
  },
  mine: {
    width: 3, pace: 40, limit: 600,
    start: () => ({ cells: blankField(MINE_WIDTH ** 2), armed: false, boom: false }),
    play(state, move, random) {
      const index = cell(move.slice(1), MINE_WIDTH ** 2);
      const at = state.cells[index];
      if (!at || at.open || state.boom) return null;
      if (move[0] === "f") return { ...state, cells: toggleFlag(state.cells, index) };
      if (move[0] !== "o" || at.flag) return null;
      const field = state.armed ? state.cells : layMines(state.cells, index, MINES, MINE_WIDTH, random);
      const next = revealMine(field, index, MINE_WIDTH);
      return { cells: next.cells, armed: true, boom: next.boom };
    },
    score: (state) => state.cells.filter((item) => item.open && !item.mine).length,
    over: (state) => state.boom || (state.armed && mineWon(state.cells)),
    won: (state) => state.armed && !state.boom && mineWon(state.cells),
  },
  tiles: {
    width: 1, pace: 35, limit: 6_000,
    start: (random) => ({ board: spawnTile(spawnTile(Array<number>(16).fill(0), random), random), score: 0 }),
    play(state, move, random) {
      if (!WAYS[move]) return null;
      const next = moveTiles(state.board, WAYS[move]);
      return next.changed ? { board: spawnTile(next.board, random), score: state.score + next.score } : null;
    },
    score: (state) => state.score,
    over: (state) => tilesOver(state.board),
    won: (state) => state.board.some((n) => n >= 2048),
  },
  garden: {
    width: 4, pace: 250, limit: GARDEN_TURNS,
    start: (random) => ({ board: newGarden(random), score: 0, moves: GARDEN_TURNS }),
    play(state, move, random) {
      if (!state.moves) return null;
      const next = playGarden(state.board, cell(move.slice(0, 2), 36), cell(move.slice(2), 36), random);
      return next && { board: next.board, score: state.score + next.score, moves: state.moves - 1 };
    },
    score: (state) => state.score,
    over: (state) => state.moves === 0,
    won: () => false,
  },
  blocks: {
    width: 1, pace: 12, limit: 40_000,
    start: (random) => newBlocks(random),
    play(state, move, random) {
      const next = DROPS[move] ? stepBlocks(state, DROPS[move], random) : state;
      return next === state ? null : next;
    },
    score: (state) => state.score,
    over: (state) => state.over,
    won: () => false,
  },
  slide: {
    width: 2, pace: 40, limit: 4_000,
    start: (random) => ({ board: newSlidePuzzle(random), moves: 0 }),
    play(state, move) {
      const next = slideTile(state.board, cell(move, 16));
      return next === state.board || slideSolved(state.board) ? null : { board: next, moves: state.moves + 1 };
    },
    score: (state) => (slideSolved(state.board) ? slideScore(state.moves) : 0),
    over: (state) => slideSolved(state.board),
    won: (state) => slideSolved(state.board),
  },
};

export type Run<G extends RunGame = RunGame> = {
  readonly game: G;
  readonly state: RunState[G];
  readonly score: number;
  readonly over: boolean;
  readonly won: boolean;
  readonly log: string;
  play(move: string): boolean;
};

/** One round: the page shows it, the server repeats it from the seed and the log. */
export function createRun<G extends RunGame>(game: G, seed: number): Run<G> {
  const rules = RULES[game] as Rules<RunState[G]>;
  const random = seeded(seed);
  let state = rules.start(random);
  const log: string[] = [];
  return {
    game,
    get state() { return state; },
    get score() { return rules.score(state); },
    get over() { return rules.over(state) || log.length >= rules.limit; },
    get won() { return rules.won(state); },
    get log() { return log.join(""); },
    play(move) {
      if (move.length !== rules.width || log.length >= rules.limit || rules.over(state)) return false;
      const next = rules.play(state, move, random);
      if (!next) return false;
      state = next;
      log.push(move);
      return true;
    },
  };
}

export type Replayed = { score: number; won: boolean; moves: number; leastMs: number };

/** Plays the log again. Any move the rules do not allow makes the whole round void. */
export function replayRun(game: RunGame, seed: number, log: string): Replayed | null {
  const { width, limit, pace } = RULES[game];
  if (!log.length || log.length % width || log.length > width * limit) return null;
  const run = createRun(game, seed);
  for (let at = 0; at < log.length; at += width) if (!run.play(log.slice(at, at + width))) return null;
  const moves = log.length / width;
  return { score: run.score, won: run.won, moves, leastMs: moves * pace };
}
