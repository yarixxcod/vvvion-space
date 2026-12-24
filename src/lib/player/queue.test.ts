import assert from "node:assert/strict";
import test from "node:test";
import { following, moved, movedIndex, shiftedIn, shiftedOut, shuffled } from "./queue.ts";
import { EQ_FREQUENCIES, EQ_PRESETS, eqGains, isEqPreset } from "./eq.ts";

test("the next track follows repeat, shuffle and the end of the queue", () => {
  const base = { length: 3, index: 1, shuffle: false, repeat: "off" as const, bag: [] };
  assert.equal(following(base), 2);
  assert.equal(following({ ...base, index: 2 }), -1);
  assert.equal(following({ ...base, index: 2, repeat: "all" }), 0);
  assert.equal(following({ ...base, repeat: "one" }), 1);
  assert.equal(following({ ...base, repeat: "one" }, true), 2);
  assert.equal(following({ ...base, length: 1, index: 0 }), -1);
  assert.equal(following({ ...base, length: 1, index: 0, repeat: "all" }), 0);
  assert.equal(following({ ...base, shuffle: true, bag: [2, 0] }), 0);
  assert.equal(following({ ...base, shuffle: true, bag: [] }), -1);
  assert.equal(following({ ...base, length: 0 }), -1);
});

test("a shuffled order has every other track once", () => {
  assert.deepEqual(shuffled(6, 2).sort(), [0, 1, 3, 4, 5]);
  assert.deepEqual(shuffled(1, 0), []);
});

test("moving an entry keeps the playing one", () => {
  for (let from = 0; from < 5; from += 1) for (let to = 0; to < 5; to += 1) for (let at = 0; at < 5; at += 1) {
    const list = ["a", "b", "c", "d", "e"];
    assert.equal(moved(list, from, to)[movedIndex(at, from, to)], list[at]);
  }
  assert.deepEqual(shiftedIn([0, 1, 2], 1, 2), [0, 3, 4]);
  assert.deepEqual(shiftedOut([0, 1, 2], 1), [0, 1]);
});

test("every equaliser preset has a gain for every band", () => {
  for (const preset of EQ_PRESETS) {
    assert.equal(eqGains(preset).length, EQ_FREQUENCIES.length);
    assert.ok(eqGains(preset).every((gain) => Math.abs(gain) <= 6));
  }
  assert.equal(isEqPreset("toString"), false);
});
