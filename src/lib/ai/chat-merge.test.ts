import assert from "node:assert/strict";
import { test } from "node:test";
import { joinRemote, mergeMessages, renewed, withGone } from "./chat-merge.ts";
import type { Chat, ChatMessage } from "./types.ts";

const say = (id: string, at: number, content = id, more: Partial<ChatMessage> = {}): ChatMessage => ({ id, role: id.startsWith("a") ? "assistant" : "user", content, createdAt: at, ...more });
const chat = (messages: ChatMessage[], updatedAt = 10, more: Partial<Chat> = {}): Chat => ({ id: "chat-0001", title: "t", createdAt: 1, updatedAt, messages, ...more });
const ids = (rows: readonly ChatMessage[]) => rows.map((row) => row.id).join(" ");

test("what two devices wrote stays, in the order of time", () => {
  const joined = mergeMessages([say("q1", 1), say("a1", 2), say("q2", 5), say("a2", 6)], [say("q1", 1), say("a1", 2), say("q3", 8)], new Set());
  assert.equal(ids(joined.messages), "q1 a1 q2 a2 q3");
  assert.equal(joined.extra, 2);
});
test("a deleted message does not come back from an old copy", () => {
  assert.equal(ids(mergeMessages([say("q1", 1)], [say("q1", 1), say("a1", 2)], new Set(["a1"])).messages), "q1");
  const before = chat([say("q1", 1), say("a1", 2)]);
  const cut = withGone(before, chat([say("q1", 1)], 20));
  assert.deepEqual(cut.gone, ["a1"]);
  const { chat: joined, unsent } = joinRemote(cut, chat([say("q1", 1), say("a1", 2)], 15));
  assert.equal(ids(joined.messages), "q1");
  assert.equal(unsent, true);
  assert.equal(joinRemote(cut, chat([say("q1", 1)], 30, { gone: ["a1"] })).unsent, false);
});
test("an answer only grows, and an older copy only adds", () => {
  const full = say("a1", 2, "весь ответ", { sync: 2_000_000_000 });
  assert.equal(mergeMessages([full], [say("a1", 2, "весь", { live: true })], new Set()).messages[0]!.content, "весь ответ");
  assert.equal(mergeMessages([full], [say("a1", 2, "весь", { stopped: true })], new Set()).messages[0]!.content, "весь");
  const old = mergeMessages([say("q1", 1, "новый текст")], [say("q1", 1, "старый"), say("q0", 0)], new Set(), true);
  assert.deepEqual([ids(old.messages), old.messages[1]!.content, old.added], ["q0 q1", "новый текст", 1]);
  assert.equal(mergeMessages([say("q1", 1)], [say("q1", 1), say("a9", 2, "")], new Set(), true).added, 0, "an empty draft of an answer is not worth keeping");
});
test("an undone deletion comes back under a new name", () => {
  const [question, answer] = renewed([say("q1", 1), say("a1", 2, "x", { replyToUserId: "q1" })]);
  assert.notEqual(question!.id, "q1");
  assert.equal(answer!.replyToUserId, question!.id);
});
