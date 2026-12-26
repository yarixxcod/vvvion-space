import assert from "node:assert/strict";
import test from "node:test";
import { isRoundNote, roundName, roundSeconds } from "./round-note.ts";

test("only a clip that was recorded as a circle is round", () => {
  assert.equal(roundName(22.6, "video/webm;codecs=vp8,opus"), "circle-23.webm");
  assert.equal(roundName(0.2, "video/mp4"), "circle-1.mp4");
  assert.equal(roundName(400, "video/mp4"), "circle-60.mp4");
  assert.equal(isRoundNote("circle-23.webm", "video/webm"), true);
  assert.equal(isRoundNote("circle.mp4", "video/mp4"), true);
  assert.equal(isRoundNote("circle-23.webm", "audio/webm"), false);
  assert.equal(isRoundNote("my circle.mp4", "video/mp4"), false);
  assert.equal(roundSeconds("circle-7.mp4"), 7);
  assert.equal(roundSeconds("film.mp4"), 0);
});
