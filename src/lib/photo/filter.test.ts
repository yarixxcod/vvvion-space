import { test } from "node:test";
import assert from "node:assert/strict";
import { EVEN, isSame, paint, PHOTO_FILTERS, photoMatrix } from "./filter.ts";

const after = (rgb: number[], ...args: Parameters<typeof photoMatrix>) => { const box = new Uint8ClampedArray([...rgb, 200]); paint(box, photoMatrix(...args)); return [...box]; };
test("no effect leaves the picture alone", () => {
  assert.equal(isSame(photoMatrix("none", EVEN)), true);
  assert.deepEqual(after([12, 130, 250], "none", EVEN), [12, 130, 250, 200]);
});
test("mono is grey, sliders move the right way, the opacity stays", () => {
  const [r, g, b, a] = after([200, 40, 90], "mono", EVEN);
  assert.ok(r === g && g === b && a === 200);
  assert.ok(after([100, 100, 100], "none", { ...EVEN, light: 60 })[0]! > 100);
  assert.ok(after([40, 40, 40], "none", { ...EVEN, contrast: 80 })[0]! < 40);
  const warm = after([120, 120, 120], "none", { ...EVEN, warmth: 100 });
  assert.ok(warm[0]! > 120 && warm[2]! < 120);
});
test("every effect keeps black dark and white light", () => {
  for (const { id } of PHOTO_FILTERS) { assert.ok(after([0, 0, 0], id, EVEN)[0]! < 40, id); assert.ok(after([255, 255, 255], id, EVEN)[0]! > 200, id); }
});
