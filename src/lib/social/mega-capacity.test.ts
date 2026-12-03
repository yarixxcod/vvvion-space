import assert from "node:assert/strict";
import test from "node:test";
import { megaBytesAvailable, megaCapacityOrder } from "./mega-capacity.ts";

test("MEGA prefers current allocatable space, excluding stale or full agents", () => {
  const base = { free: 10, reserved: 2, floor: 3, used: 10, agentVersion: 2, fresh: true };
  const tight = { ...base, id: "tight" };
  const stale = { ...base, id: "stale", free: 99, fresh: false };
  const full = { ...base, id: "full", floor: 10 };
  const open = { ...base, id: "open", free: 20, used: 30 };
  const legacy = { ...base, id: "legacy", agentVersion: 0, free: null };
  assert.equal(megaBytesAvailable({ free: 8, reserved: 9, floor: 2 }), 0);
  assert.deepEqual(megaCapacityOrder([tight, stale, full, open, legacy], 5).map((row) => row.id), ["open", "tight", "legacy"]);
  assert.deepEqual(megaCapacityOrder([tight, stale, legacy], 6).map((row) => row.id), ["legacy"]);
});
