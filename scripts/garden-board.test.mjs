import assert from "node:assert/strict";
import { test } from "node:test";
import { gardenHasMove, gardenMatches, newGarden, playGarden, swapGarden } from "../src/lib/games/garden.ts";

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
