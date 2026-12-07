import { test } from "node:test";
import assert from "node:assert/strict";
import { HISTORY_SEARCH_MAX_PAGES, isSwipeReply, isVoiceCancelGesture, loadHistoryMatch, reuseThreadRows, threadDate, threadDay } from "./circle-thread-view.ts";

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

test("opening an unloaded search hit pages backward in stable order", async () => {
  const row = (id: string, at: number) => ({ id, createdAt: `2026-12-07T09:00:00.00000${at}Z` });
  const cursor = row("latest", 5);
  const middle = row("middle", 3);
  const found = row("wanted", 2);
  const lookedUp: string[] = [];
  const result = await loadHistoryMatch(cursor, "wanted", async (before) => {
    lookedUp.push(before.createdAt);
    return before.id === "latest"
      ? { rows: [middle, row("more-recent", 4)], hasMore: true }
      : { rows: [row("oldest", 1), found], hasMore: false };
  }, new AbortController().signal);
  assert.deepEqual(lookedUp, [cursor.createdAt, middle.createdAt]);
  assert.deepEqual(result.rows.map(row => row.id), ["oldest", "wanted", "middle", "more-recent"]);
  assert.equal(result.found, true);
  assert.equal(result.hasMore, false);
});

test("search history pagination is bounded and stops on dismissal", async () => {
  let calls = 0;
  const job = new AbortController();
  const first = { id: "first", createdAt: "2026-12-07T09:00:00Z" };
  const older = async () => ({ rows: [{ id: String(++calls), createdAt: first.createdAt }], hasMore: true });
  const exhausted = await loadHistoryMatch(first, "missing", older, job.signal);
  assert.equal(exhausted.found, false);
  assert.equal(calls, HISTORY_SEARCH_MAX_PAGES);
  const dismissed = await loadHistoryMatch(first, "found-too-late", async () => {
    job.abort();
    return { rows: [{ id: "found-too-late", createdAt: first.createdAt }], hasMore: true };
  }, job.signal);
  assert.deepEqual(dismissed.rows, []);
  assert.equal(dismissed.found, false);
});

test("left or upward recording gestures cancel; slight movement or other directions do not", () => {
  assert.equal(isVoiceCancelGesture(-52, 0), true);
  assert.equal(isVoiceCancelGesture(10, -65), true);
  assert.equal(isVoiceCancelGesture(-20, -22), false);
  assert.equal(isVoiceCancelGesture(65, 65), false);
});
