import assert from "node:assert/strict";
import test from "node:test";
import { FLOAT_MAX, floatRate } from "./vubli-float.ts";
import { minRubForVub, quote } from "./vubli-rate.ts";

const HOUR = 500_000;
const steady = (perHour: number, last24 = perHour) => new Map(Array.from({ length: 360 }, (_, i) => [HOUR - 1 - i, i < 24 ? last24 : perHour] as const));

test("ordinary spending keeps ten Vubli per ruble", () => {
  assert.equal(floatRate(new Map(), HOUR).perRubX1000, 10_000);
  assert.equal(floatRate(steady(1_000), HOUR).perRubX1000, 10_000);
});

test("busy days make a Vubli dearer, quiet ones cheaper, never beyond the corridor", () => {
  const busy = floatRate(steady(1_000, 2_000), HOUR).perRubX1000;
  const quiet = floatRate(steady(1_000, 400), HOUR).perRubX1000;
  assert.ok(busy < 10_000 && quiet > 10_000);
  for (const last of [0, 1, 1e3, 1e7, 1e9]) {
    const rate = floatRate(steady(1_000, last), HOUR).perRubX1000;
    assert.ok(Math.abs(rate / 10_000 - 1) <= FLOAT_MAX + 0.005, String(rate));
    assert.equal(rate % 100, 0);
  }
});

test("top-ups follow the rate, keep the volume bonus and always cover the asked amount", () => {
  assert.equal(quote(1000, 9_600).vubliTotal, 9_600);
  const row = quote(5000, 10_500);
  assert.equal(row.vubliTotal, 54_600);
  assert.equal(row.vubliPurchased + row.vubliBonus, row.vubliTotal);
  assert.equal(row.bonusPct, 4);
  for (const base of [9_450, 10_000, 10_550]) for (const need of [600, 5_321, 20_000]) assert.ok(quote(minRubForVub(need, base), base).vubliTotal >= need);
});
