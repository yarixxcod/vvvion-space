import assert from "node:assert/strict";
import test from "node:test";
import { aiHealth, fillHours, nodesHealth, overall, type StatusReport } from "./status-core.ts";

const H = 3_600_000;
test("AI health follows recent traffic and stays quiet without it", () => {
  assert.equal(aiHealth(fillHours([], 100 * H)), "ok");
  const now = 100 * H + 5;
  assert.equal(aiHealth(fillHours([{ at: 100 * H, requests: 20, accepted: 0 }], now)), "down");
  assert.equal(aiHealth(fillHours([{ at: 99 * H, requests: 20, accepted: 8 }], now)), "slow");
  assert.equal(aiHealth(fillHours([{ at: 80 * H, requests: 20, accepted: 0 }], now)), "ok", "old trouble is over");
  assert.equal(fillHours([], now).length, 24);
});

test("one broken part is partial trouble, a silent database is an outage", () => {
  const part = { state: "ok" as const };
  const report = { database: { ...part, ms: 1 }, ai: part, disk: part, mega: { state: "off" }, vpn: part, payments: { state: "off" }, push: part, jobs: { state: "off", at: null } } as unknown as StatusReport;
  assert.equal(overall(report), "ok");
  assert.equal(overall({ ...report, vpn: { state: "down", up: 0, total: 2 } }), "partial");
  assert.equal(overall({ ...report, database: { state: "down", ms: null } }), "down");
  assert.deepEqual([nodesHealth(0, 0), nodesHealth(0, 2), nodesHealth(1, 2), nodesHealth(2, 2)], ["off", "down", "slow", "ok"]);
});
