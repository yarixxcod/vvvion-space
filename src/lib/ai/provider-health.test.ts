import assert from "node:assert/strict";
import test from "node:test";
import { healthyWait, noteProviderFault, noteProviderReply, orderByHealth, resetProviderHealth, stickySlot } from "./provider-health.ts";
import { judgeProvider } from "./provider-care-core.ts";

const ids = (rows: { id?: string }[]) => rows.map((row) => row.id).join("");
const abc = [{ id: "a" }, { id: "b" }, { id: "c" }];

test("a failing provider steps back, is never dropped, and returns after a good reply", () => {
  resetProviderHealth();
  const now = 1_000_000;
  noteProviderFault("a", 503, 0, now);
  assert.equal(ids(orderByHealth(abc, now)), "abc", "one error is not a pattern");
  noteProviderFault("a", 503, 0, now);
  assert.equal(ids(orderByHealth(abc, now)), "bca");
  assert.equal(ids(orderByHealth(abc, now + 16_000)), "abc", "it is tried again after a short rest");
  noteProviderFault("b", 401, 0, now);
  assert.equal(ids(orderByHealth(abc, now + 16_000)), "acb", "a rejected key rests at once");
  noteProviderReply("b", 400, now);
  assert.equal(ids(orderByHealth(abc, now + 16_000)), "abc");
  noteProviderFault("c", 422, 0, now);
  noteProviderFault("c", 400, 0, now);
  assert.equal(ids(orderByHealth(abc, now + 16_000)), "abc", "our own bad parameters are not its fault");
  assert.equal(ids(orderByHealth([{ id: "a", paused: true }, { id: "b" }], now + 16_000)), "ba");
});

test("a much slower provider gives way, similar ones keep sharing the load", () => {
  resetProviderHealth();
  const now = 2_000_000;
  for (let i = 0; i < 4; i++) {
    noteProviderReply("a", 9_000, now);
    noteProviderReply("b", 900, now);
    noteProviderReply("c", 1_800, now);
  }
  assert.equal(ids(orderByHealth(abc, now)), "bca");
  assert.equal(ids(orderByHealth(abc, now + 11 * 60_000)), "abc", "old measurements expire");
  assert.equal(healthyWait("b", 25_000, true, now), 12_000);
  assert.equal(healthyWait("b", 25_000, false, now), 25_000, "the only provider keeps the full limit");
  assert.equal(healthyWait("unknown", 25_000, true, now), 25_000);
});

test("one conversation keeps its provider and many conversations spread out", () => {
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 4_000; i++) counts[stickySlot(`model:chat-${i}`, 4)]! += 1;
  assert.ok(counts.every((count) => count > 800 && count < 1_200), String(counts));
  assert.equal(stickySlot("model:chat-7", 4), stickySlot("model:chat-7", 4));
});

const HOUR = 3_600_000;
const now = Date.parse("2026-12-23T12:00:00Z");
const rules = { pauseHours: 6, removeDays: 7 };
const failing = (from: number, to: number, code = "503", each = 1) =>
  Array.from({ length: from - to }, (_, i) => ({ hour: now - (from - i) * HOUR, accepted: 0, errors: { [code]: each } }));

test("care waits for a long unbroken failure", () => {
  assert.equal(judgeProvider([], rules, now).verdict, "ok");
  assert.equal(judgeProvider(failing(4, 0), rules, now).verdict, "ok");
  assert.equal(judgeProvider(failing(8, 0), rules, now).verdict, "pause");
  assert.deepEqual(judgeProvider(failing(8 * 24, 0, "401"), rules, now), { verdict: "remove", reason: "401", failures: 192 });
  const answeredOnce = [...failing(8 * 24, 0), { hour: now - 2 * HOUR, accepted: 1, errors: {} }];
  assert.equal(judgeProvider(answeredOnce, rules, now).verdict, "ok");
  assert.equal(judgeProvider(failing(8 * 24, 0, "429"), rules, now).verdict, "ok", "limits are not a breakdown");
  assert.equal(judgeProvider(failing(8 * 24, 0, "400"), rules, now).verdict, "ok");
  assert.equal(judgeProvider([{ hour: now - 9 * 24 * HOUR, accepted: 0, errors: { "503": 50 } }], rules, now).verdict, "ok", "one bad hour long ago");
  const onlyBroken = failing(8 * 24, 0, "empty").map((row) => ({ ...row, accepted: 1 }));
  assert.equal(judgeProvider(onlyBroken, rules, now).verdict, "remove", "an accepted request with an empty stream is still a failure");
});
