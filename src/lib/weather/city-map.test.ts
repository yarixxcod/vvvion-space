import assert from "node:assert/strict";
import test from "node:test";
import { drawMap, frameOf, MAP_HEIGHT, MAP_WIDTH, simpler } from "./city-map.ts";

test("a bigger city takes a bigger piece of land, in the same proportion", () => {
  const big = frameOf(43.25, 76.95, 2_000_000), small = frameOf(43.25, 76.95, 10_000);
  assert.ok(big.east - big.west > small.east - small.west);
  const km = (big.east - big.west) * 111.32 * Math.cos((43.25 * Math.PI) / 180);
  assert.ok(Math.abs(km / ((big.north - big.south) * 110.57) - MAP_WIDTH / MAP_HEIGHT) < 0.01);
});
test("a straight street keeps only its ends", () => {
  assert.deepEqual(simpler([[0, 0], [5, 0], [10, 0]], 1), [[0, 0], [10, 0]]);
  assert.equal(simpler([[0, 0], [5, 9], [10, 0]], 1).length, 3);
});
test("streets and rivers land on their own paths; a broken answer draws nothing", () => {
  const frame = { south: 0, west: 0, north: 1, east: 1 };
  const way = (tags: object, points: [number, number][]) => ({ type: "way", tags, geometry: points.map(([lat, lon]) => ({ lat, lon })) });
  const map = drawMap({ elements: [way({ highway: "primary" }, [[0.5, 0], [0.5, 1]]), way({ highway: "secondary" }, [[0, 0.5], [1, 0.5]]), way({ waterway: "river" }, [[0, 0], [1, 1]])] }, frame);
  assert.equal(map?.roads, "M0 310L1000 310");
  assert.equal(map?.streets, "M500 620L500 0");
  assert.equal(map?.water, "M0 620L1000 0");
  assert.equal(drawMap({ elements: "x" }, frame), null);
  assert.equal(drawMap({ elements: [way({ waterway: "river" }, [[0, 0], [1, 1]])] }, frame), null);
});
