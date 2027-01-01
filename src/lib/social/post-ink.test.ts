import assert from "node:assert/strict";
import test from "node:test";
import { contrast, gradientColors, readableInk, readColor, type Rgba } from "./post-ink";

const night: Rgba[] = gradientColors("linear-gradient(135deg, rgb(42, 20, 99), rgb(27, 36, 100) 50%, rgb(11, 79, 108))");
const paper: Rgba = [244, 242, 238, 1];

test("colours are read as browsers compute them", () => {
  assert.deepEqual(readColor("rgb(1, 2, 3)"), [1, 2, 3, 1]);
  assert.deepEqual(readColor("rgba(1, 2, 3, 0.5)"), [1, 2, 3, 0.5]);
  assert.deepEqual(readColor("color(srgb 1 0 0 / 0.5)"), [255, 0, 0, 0.5]);
  assert.equal(readColor("none"), null);
  assert.equal(night.length, 3);
  assert.deepEqual(gradientColors("none"), []);
});
test("dark words on a dark card become light, a readable colour stays", () => {
  const next = readableInk([28, 27, 25, 1], night)!;
  for (const ground of night) assert.ok(contrast(next, ground) >= 8);
  assert.equal(readableInk([255, 255, 255, 1], night), null);
  assert.equal(readableInk([179, 38, 30, 1], [paper]), null);
});
test("a pale colour of the author is made darker on paper and keeps its hue", () => {
  const next = readableInk([255, 200, 60, 1], [paper])!;
  assert.ok(contrast(next, paper) >= 3.6);
  assert.ok(next[0] > next[1] && next[1] > next[2]);
});
