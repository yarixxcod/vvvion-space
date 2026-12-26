import assert from "node:assert/strict";
import test from "node:test";
import { postBackground, postColor } from "./post-color.ts";

test("colours become one form", () => {
  assert.equal(postColor("#fff"), "#ffffffff");
  assert.equal(postColor("#11223380"), "#80112233");
  assert.equal(postColor("rgba(255, 0, 0, .5)"), "#80ff0000");
  assert.equal(postColor("hsl(120 100% 50%)"), "#ff00ff00");
  assert.equal(postColor("var(--accent)"), "@accent");
  assert.equal(postColor("var(--secret)"), null);
  assert.equal(postColor("constructor"), null);
});
test("a gradient keeps its angle and stops", () => {
  assert.deepEqual(postBackground("linear-gradient(135deg, #2b1055, rgba(0,0,0,.5) 40%, #7597de)"), { angle: 135, stops: [["#ff2b1055", 0], ["#80000000", .4], ["#ff7597de", 1]] });
  assert.deepEqual(postBackground("linear-gradient(to right, red, blue)"), { angle: 90, stops: [["#ffff0000", 0], ["#ff0000ff", 1]] });
  assert.equal(postBackground("#123456"), "#ff123456");
});
