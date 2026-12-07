import assert from "node:assert/strict";
import { test } from "node:test";
import {
  newSlidePuzzle,
  SLIDE_GOAL,
  slideScore,
  slideSolved,
  slideTile,
} from "../src/lib/games/slide-puzzle.ts";

test("a tile moves only into a neighboring gap and cannot wrap grid rows", () => {
  assert.equal(slideTile(SLIDE_GOAL, 11)[15], 12);
  const gapAtLeft = slideTile(slideTile(slideTile(SLIDE_GOAL, 14), 13), 12);
  assert.equal(slideTile(gapAtLeft, 11), gapAtLeft);
  assert.equal(slideSolved(SLIDE_GOAL), true);
});

test("shuffles remain valid, unsolved and solvable; scores never affect wallets", () => {
  for (const sample of [0, 0.2, 0.5, 0.71, 0.99]) {
    const board = newSlidePuzzle(() => sample);
    assert.equal(slideSolved(board), false);
    assert.deepEqual(
      [...board].sort((a, b) => a - b),
      Array.from({ length: 16 }, (_, i) => i),
    );
    const tiles = board.filter(Boolean);
    const inversions = tiles.flatMap((a, i) => tiles.slice(i + 1).filter((b) => a > b)).length;
    assert.equal((inversions + 4 - Math.floor(board.indexOf(0) / 4)) % 2, 1);
  }
  assert.equal(slideScore(10), 480);
  assert.equal(slideScore(1000), 1);
});
