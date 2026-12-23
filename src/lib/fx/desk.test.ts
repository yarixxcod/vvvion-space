import assert from "node:assert/strict";
import test from "node:test";
import { change, cross, lastDays, parseUsdDay, series } from "./desk.ts";

const day = (date: string, kzt: number, rub: number) => parseUsdDay({ date, usd: { kzt, rub, eur: 0.9, cny: "7.1", gbp: 0, junk: 5 } })!;

test("a day of rates is cleaned and crossed through the dollar", () => {
  const row = day("2026-12-22", 500, 100);
  assert.deepEqual(row.rates, { USD: 1, EUR: 0.9, RUB: 100, KZT: 500, CNY: 7.1 });
  assert.equal(cross(row.rates, "RUB", "KZT"), 5);
  assert.equal(cross(row.rates, "GBP", "KZT"), null);
  assert.equal(parseUsdDay({ date: "today", usd: { kzt: 1 } }), null);
  assert.equal(parseUsdDay("<html>"), null);
});

test("change and chart use only real days", () => {
  const desk = { days: [day("2026-12-21", 500, 100), day("2026-12-22", 510, 100)] };
  assert.equal(Math.round(change(desk, "USD", "KZT", 1)! * 100), 200);
  assert.equal(change(desk, "USD", "KZT", 7), null);
  assert.equal(series(desk, "RUB", "KZT", 30).length, 2);
  assert.deepEqual(lastDays(3, Date.parse("2026-01-01T10:00:00Z")), ["2025-12-30", "2025-12-31", "2026-01-01"]);
});
