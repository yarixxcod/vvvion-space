import assert from "node:assert/strict";
import { test } from "node:test";
import { COLS, ROWS, blockView, newBlocks, stepBlocks } from "../src/lib/games/block-drop.ts";

test("falling blocks stay in bounds, rotate against walls, and do not mutate old boards", () => {
  const first = newBlocks(() => 0.99);
  const atWall = Array.from({ length: 12 }).reduce((state) => stepBlocks(state, "left"), first);
  assert.equal(atWall.piece.x, 0);
  const rotated = stepBlocks(atWall, "rotate");
  assert.equal(rotated.piece.shape.length, 4);
  const landed = stepBlocks(rotated, "drop", () => 0.5);
  assert.equal(landed.board.flat().filter(Boolean).length, 4);
  assert.equal(first.board.flat().filter(Boolean).length, 0);
  assert.equal(blockView(landed).flat().filter(Boolean).length, 8);
});

test("cleared lines score and blocked spawning ends the round", () => {
  const first = newBlocks(() => 0.99);
  const last = first.board[ROWS - 1];
  last.fill(7, 4, COLS);
  const cleared = stepBlocks({ ...first, piece: { ...first.piece, x: 0 } }, "drop");
  assert.equal(cleared.score, 100);
  assert.equal(cleared.lines, 1);
  assert.equal(cleared.board.flat().filter(Boolean).length, 0);

  const full = newBlocks(() => 0.99);
  full.board[1][3] = 4;
  const over = stepBlocks(full, "drop");
  assert.equal(over.over, true);
  assert.equal(stepBlocks(over, "rotate"), over);
});
