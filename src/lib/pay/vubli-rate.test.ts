import assert from "node:assert/strict";
import test from "node:test";
import { minRubForVub, packagesBody, quote, tierBonusPct, TopupError } from "./vubli-rate.ts";

test("rate steps and bucket split", () => {
  const samples = [
    [50, 500, 500, 0],
    [99, 990, 990, 0],
    [100, 1000, 1000, 0],
    [300, 3000, 3000, 0],
    [499, 4990, 4990, 0],
    [500, 5000, 5000, 0],
    [1000, 10000, 10000, 0],
    [1999, 19990, 19990, 0],
    [2000, 20400, 20000, 400],
    [2500, 25500, 25000, 500],
    [4999, 50990, 49990, 1000],
    [5000, 52000, 50000, 2000],
    [9999, 103990, 99990, 4000],
    [10000, 106000, 100000, 6000],
  ] as const;
  for (const [rub, total, purchased, bonus] of samples) {
    const row = quote(rub);
    assert.equal(row.vubliTotal, total, String(rub));
    assert.equal(row.vubliPurchased, purchased, String(rub));
    assert.equal(row.vubliBonus, bonus, String(rub));
    assert.equal(row.vubliPurchased + row.vubliBonus, row.vubliTotal);
    assert.ok(row.vubliPurchased <= rub * 10);
  }
});

test("vubli total never falls as rubles rise", () => {
  let prev = quote(50).vubliTotal;
  for (let rub = 51; rub <= 50000; rub += 1) {
    const total = quote(rub).vubliTotal;
    assert.ok(total >= prev, `${rub}: ${total} < ${prev}`);
    prev = total;
  }
});

test("quote rejects junk amounts", () => {
  for (const rub of [49, 50001, 10.5, Number.NaN, -1, 0]) {
    assert.throws(() => quote(rub), (err: unknown) => err instanceof TopupError && err.code === "amount_out_of_range");
  }
});

test("min rub covers the shortfall", () => {
  assert.equal(minRubForVub(500), 50);
  assert.equal(minRubForVub(501), 51);
  assert.equal(minRubForVub(52000), 5000);
  assert.equal(minRubForVub(9_000_000), 50000);
  const need = 310;
  assert.ok(quote(minRubForVub(need)).vubliTotal >= need);
});

test("packages are round at every step of the rate and a bigger one is never worse", () => {
  for (let base = 9_400; base <= 10_600; base += 100) {
    const { presets } = packagesBody(base);
    assert.equal(presets.length, 6);
    for (const pack of presets) assert.equal(pack.vubli % 10, 0);
    assert.ok(quote(10_000, base).vubliTotal > 2 * quote(5_000, base).vubliTotal);
  }
  assert.deepEqual(packagesBody().presets.map((pack) => pack.vubli), [1_000, 3_000, 5_000, 10_000, 25_500, 52_000]);
  assert.equal(tierBonusPct("xs"), -4);
});
