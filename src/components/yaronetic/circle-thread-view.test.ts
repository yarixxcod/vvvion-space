import { test } from "node:test";
import assert from "node:assert/strict";
import { isSwipeReply, reuseThreadRows, threadDate, threadDay } from "./circle-thread-view.ts";

test("day labels follow the selected locale and use local calendar boundaries", () => {
  const now = new Date(2026, 11, 7, 0, 4);
  const yesterday = new Date(2026, 11, 6, 23, 58).toISOString();
  assert.equal(threadDate(yesterday, "en", "divider", now), "Yesterday");
  assert.equal(threadDate(yesterday, "en", "message", now), "23:58");
  assert.equal(threadDate(now.toISOString(), "kk", "divider", now), "Бүгін");
  assert.notEqual(threadDay(now.toISOString()), threadDay(yesterday));
  assert.equal(threadDate("invalid", "ru", "divider", now), "");
});

test("an unchanged refresh preserves the array and an edit only replaces that row", () => {
  const rows = [{ id: "one", body: "hello", files: [] }, { id: "two", body: "hey", files: [] }];
  assert.equal(reuseThreadRows(rows, structuredClone(rows)), rows);
  const changed = structuredClone(rows);
  changed[1].body = "edit";
  const next = reuseThreadRows(rows, changed);
  assert.equal(next[0], rows[0]);
  assert.equal(next[1].body, "edit");
});

test("quick left swipe replies but edge-back, scrolling, and holds do not", () => {
  assert.equal(isSwipeReply(-64, 12, 220), true);
  assert.equal(isSwipeReply(70, 0, 100), false);
  assert.equal(isSwipeReply(-90, 41, 100), false);
  assert.equal(isSwipeReply(-90, 0, 560), false);
});
