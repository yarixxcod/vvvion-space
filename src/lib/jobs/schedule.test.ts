import assert from "node:assert/strict";
import test from "node:test";
import { dueSince, JOBS, jobsHealth } from "./schedule.ts";

const job = (name: string) => JOBS.find((item) => item.name === name)!;
const due = (name: string, last: string, now: string) => new Date(last) < dueSince(job(name), new Date(now));

test("payments run every ten minutes and the calendar every minute", () => {
  assert.equal(due("payments", "2026-12-24T10:00:00Z", "2026-12-24T10:09:00Z"), false);
  assert.equal(due("payments", "2026-12-24T10:00:00Z", "2026-12-24T10:09:59Z"), true);
  assert.equal(due("calendar", "2026-12-24T10:00:00Z", "2026-12-24T10:00:30Z"), false);
  assert.equal(due("calendar", "2026-12-24T10:00:00Z", "2026-12-24T10:00:59.990Z"), true);
});

test("daily jobs run once after 03:00 UTC whatever minute the server wakes up", () => {
  for (const name of ["daily", "payments-full"]) {
    assert.equal(due(name, "2026-12-24T01:00:00Z", "2026-12-24T02:59:00Z"), false);
    assert.equal(due(name, "2026-12-24T01:00:00Z", "2026-12-24T03:00:00Z"), true);
    assert.equal(due(name, "2026-12-24T03:00:10Z", "2026-12-24T03:01:00Z"), false);
    assert.equal(due(name, "2026-12-24T03:00:10Z", "2026-12-25T02:59:00Z"), false);
    // The server was down at 03:00: the run is caught up, once.
    assert.equal(due(name, "2026-12-23T03:00:10Z", "2026-12-24T14:20:00Z"), true);
    assert.equal(due(name, "2026-12-24T14:20:00Z", "2026-12-24T14:21:00Z"), false);
  }
});

test("status tells stopped timers from a failed job", () => {
  const now = Date.parse("2026-12-24T10:00:00Z");
  const row = (finished_at: string | null, failed = false) => [{ name: "calendar", finished_at, failed }];
  assert.equal(jobsHealth(row("2026-12-24T09:59:10Z"), true, now).state, "ok");
  assert.equal(jobsHealth(row("2026-12-24T09:59:10Z", true), true, now).state, "slow");
  assert.equal(jobsHealth(row("2026-12-24T09:40:00Z"), true, now).state, "down");
  assert.equal(jobsHealth(row(null), true, now).state, "down");
  assert.equal(jobsHealth(row(null), false, now).state, "off");
});
