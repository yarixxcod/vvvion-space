import assert from "node:assert/strict";
import test from "node:test";
import { goodFor, pace, wobble } from "./measure.ts";

test("the slow start of a line does not spoil its pace", () => {
  const marks = Array.from({ length: 50 }, (_, i) => { const at = (i + 1) * 100; return { at, bytes: at <= 1_000 ? at * 100 : 100_000 + (at - 1_000) * 12_500 }; });
  assert.ok(Math.abs(pace(marks) - 100) < 1);
  assert.equal(pace([]), 0);
  assert.ok(pace([{ at: 100, bytes: 125_000 }]) > 9);
});
test("wobble needs two answers", () => {
  assert.equal(wobble([10]), null);
  assert.equal(wobble([10, 14, 12]), 3);
});
test("the verdict looks at the delay under load too", () => {
  const line = { download: 90, upload: 40, ping: 12, jitter: 2, loaded: 20 };
  assert.deepEqual(goodFor(line), { hd: 2, uhd: 2, calls: 2, games: 2, work: 2 });
  assert.equal(goodFor({ ...line, loaded: 400 }).games, 0);
  assert.equal(goodFor({ download: 5, upload: 1, ping: 80, jitter: 5, loaded: 90 }).uhd, 0);
});
