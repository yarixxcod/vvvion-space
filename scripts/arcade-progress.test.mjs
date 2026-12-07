import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRACTICE_IDS,
  restorePractice,
  dailyVariety,
  awardPractice,
  gardenHasMove,
  gardenMatches,
  newGarden,
  playGarden,
  swapGarden,
} from "../src/lib/games/arcade.ts";

test("garden generates a clean board with available moves even with degenerate RNG", () => {
  for (const random of [() => 0, () => 0.5, () => 0.9999, Math.random]) {
    for (let i = 0; i < 10; i++) {
      const board = newGarden(random);
      assert.equal(board.length, 36);
      assert.equal(gardenMatches(board).size, 0);
      assert.equal(gardenHasMove(board), true);
      assert.equal(swapGarden(board, -1, 0), null);
      assert.equal(swapGarden(board, 5, 6), null);
      assert.equal(swapGarden(board, 0, 0), null);
      const before = board.slice();
      let move;
      for (let first = 0; first < board.length && !move; first++) {
        for (const second of [first + 1, first + 6]) {
          move = playGarden(board, first, second, random);
          if (move) break;
        }
      }
      assert.deepEqual(board, before);
      assert.ok(move?.score >= 3);
      assert.equal(gardenMatches(move.board).size, 0);
      assert.ok(gardenHasMove(move.board));
    }
  }
});

test("practice awards bonuses once per UTC day and preserves records and settings", () => {
  const day = "2026-12-07";
  const start = restorePractice(
    { wallet: 999, sound: true, total: -999, daily: { garden: 100 } },
    day,
  );
  assert.equal(start.total, 0);
  assert.equal(start.sound, true);
  assert.equal(dailyVariety(start), 0);
  assert.equal("wallet" in start, false);
  let next = awardPractice(start, "garden", 40, day);
  assert.equal(next.points, 10);
  next = awardPractice(next, "trivia", 8, day);
  assert.equal(next.points, 35);
  next = awardPractice(next, "garden", 30, day);
  assert.equal(next.points, 45);
  next = awardPractice(next, "garden", 10, day);
  assert.equal(next.points, 45);
  assert.equal(next.best.garden, 40);
  next = awardPractice(next, "blocks", 11, day);
  next = awardPractice(next, "slide", 17, day);
  assert.deepEqual(Object.keys(next.played), [...PRACTICE_IDS]);
  assert.equal(next.points, 65);
  const tomorrow = awardPractice(next, "garden", 60, "2026-12-08");
  assert.equal(tomorrow.points, 75);
  assert.equal(tomorrow.total, 7);
  assert.equal(tomorrow.best.garden, 60);
  assert.equal(tomorrow.best.trivia, 8);
  assert.equal(dailyVariety(tomorrow), 1);
  assert.equal(tomorrow.daily.garden, 1);
  assert.equal(tomorrow.daily.trivia, 0);
});

test("corrupt and oversized saves are normalized to a fixed schema", () => {
  const safe = restorePractice(
    {
      total: 2e10,
      points: -10,
      played: { garden: Infinity, trivia: 2.5, blocks: "999" },
      sound: "true",
      best: { nonexistent: 4 },
    },
    "2026-12-07",
  );
  assert.equal(safe.total, 1e6);
  assert.equal(safe.points, 0);
  assert.deepEqual(Object.values(safe.played), [0, 0, 0, 0]);
  assert.deepEqual(Object.keys(safe.best), [...PRACTICE_IDS]);
  assert.equal(safe.sound, false);
});
