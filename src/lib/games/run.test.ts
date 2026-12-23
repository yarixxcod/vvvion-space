import assert from "node:assert/strict";
import { test } from "node:test";
import { createRun, replayRun, RUN_GAMES, type RunGame } from "./run.ts";
import { dailyPoints, extendStreak, liveStreak, runPrize, weekStart, streakPay } from "./rewards.ts";

const two = (n: number) => String(n).padStart(2, "0");
function moves(game: RunGame): string[] {
  if (game === "tiles" || game === "snake") return ["u", "l", "d", "r"];
  if (game === "blocks") return ["l", "r", "t", "d", "p"];
  if (game === "slide") return Array.from({ length: 16 }, (_, i) => two(i));
  if (game === "mine") return Array.from({ length: 81 }, (_, i) => `o${two(i)}`);
  return Array.from({ length: 36 }, (_, i) => [`${two(i)}${two(Math.min(35, i + 1))}`, `${two(i)}${two(Math.min(35, i + 6))}`]).flat();
}

test("the server gets the same result from the seed and the log", () => {
  for (const game of RUN_GAMES) {
    for (let seed = 1; seed < 12; seed++) {
      const run = createRun(game, seed * 7919);
      const all = moves(game);
      for (let i = 0, at = seed; i < 900 && !run.over; i++) { at = (at * 31 + 7) % all.length; run.play(all[at]!); }
      if (!run.log) continue;
      const back = replayRun(game, seed * 7919, run.log);
      assert.ok(back, game);
      assert.equal(back.score, run.score, game);
      assert.equal(back.won, run.won, game);
    }
  }
});

test("made-up logs are void", () => {
  assert.equal(replayRun("tiles", 5, "x"), null);
  assert.equal(replayRun("tiles", 5, ""), null);
  assert.equal(replayRun("garden", 5, "0035"), null, "cells that do not touch");
  assert.equal(replayRun("mine", 5, "o99"), null);
  assert.equal(replayRun("slide", 5, "0"), null);
  const run = createRun("garden", 5);
  for (const move of moves("garden")) run.play(move);
  assert.equal(replayRun("garden", 5, run.log + run.log), null, "more turns than the round has");
  assert.equal(replayRun("snake", 5, "u".repeat(60)), null, "moves after the end");
});

test("prizes, points, streak and week", () => {
  assert.equal(runPrize("snake", 4, false), 0);
  assert.equal(runPrize("snake", 12, false), 5);
  assert.equal(runPrize("mine", 71, false), 0);
  assert.equal(runPrize("mine", 71, true), 8);
  assert.equal(dailyPoints("snake", 25), 100);
  assert.equal(dailyPoints("snake", 5000), 150);
  let streak = extendStreak({ days: 0, best: 0, freezes: 0, lastDay: null }, "2026-12-01");
  for (let i = 2; i <= 7; i++) streak = extendStreak(streak, `2026-12-0${i}`);
  assert.deepEqual(streak, { days: 7, best: 7, freezes: 1, lastDay: "2026-12-07" });
  assert.equal(streakPay(7), 20);
  assert.equal(extendStreak(streak, "2026-12-07"), streak, "one step a day");
  assert.equal(extendStreak(streak, "2026-12-09").days, 8, "the freeze covers one missed day");
  assert.equal(extendStreak(streak, "2026-12-09").freezes, 0);
  assert.equal(extendStreak(streak, "2026-12-10").days, 1);
  assert.equal(liveStreak(streak, "2026-12-10").days, 0);
  assert.equal(weekStart("2026-12-24"), "2026-12-21");
  assert.equal(weekStart("2026-12-21"), "2026-12-21");
  assert.equal(weekStart("2026-12-27"), "2026-12-21");
});
