import assert from "node:assert/strict";
import test from "node:test";
import { initialChat } from "../src/lib/ai/chat-startup.ts";

const sample = (id, createdAt, updatedAt, ...messageTimes) => ({
  id, title: id, createdAt, updatedAt,
  messages: messageTimes.map((createdAt, index) => ({
    id: `${id}-${index}`, role: index % 2 ? "assistant" : "user", content: "Example", createdAt,
  })),
});
const state = { active: false, userChose: false };

test("startup compares actual conversation activity after local/cloud merge regardless of storage order", () => {
  const readOld = sample("readOld", 10, 1000, 10, 20);
  const recentCloud = sample("recentCloud", 15, 50, 15, 50);
  const empty = sample("empty", 5000, 5000);
  assert.equal(initialChat([empty, readOld, recentCloud], state), recentCloud);
  assert.equal(initialChat([recentCloud, readOld, empty], state), recentCloud);
  assert.equal(initialChat([empty], state), undefined);
});

test("an existing explicit chat link wins; an unknown link falls back to the latest", () => {
  const earlier = sample("old", 10, 15, 10);
  const current = sample("new", 18, 20, 18, 20);
  assert.equal(initialChat([earlier, current], { ...state, linkedId: "old" }), earlier);
  assert.equal(initialChat([earlier, current], { ...state, linkedId: "deleted" }), current);
});

test("a selection, blank New Chat, or an in-flight composer is not overridden by async history", () => {
  const rows = [sample("old", 10, 12, 10)];
  assert.equal(initialChat(rows, { ...state, userChose: true, linkedId: "old" }), undefined);
  assert.equal(initialChat(rows, { ...state, active: true }), undefined);
});

test("legacy records fall back to creation time; equal activity breaks ties by updated time", () => {
  const legacy = sample("old", 10, 100, NaN);
  const current = sample("new", 18, 20, 18);
  const tied = sample("same", 18, 30, 18);
  assert.equal(initialChat([legacy, current], state), current);
  assert.equal(initialChat([legacy, current, tied], state), tied);
});
