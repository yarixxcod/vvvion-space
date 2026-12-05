import assert from "node:assert/strict";
import test from "node:test";
import { mergeCircleRows, sendCircleBatch, shiftedCircleRows, threadedDraftKey } from "../src/lib/social/circle-outbox.ts";

test("retry resumes after acknowledged attachments using the original message id", async () => {
  const calls = [];
  const upload = async (file, state) => {
    calls.push([file, state.messageId]);
    if (calls.length === 2) throw Error("temporary failure");
    return { messageId: "sent-id" };
  };
  const result = await sendCircleBatch({ body: "caption", files: ["first", "second", "third"], index: 0 }, upload);
  assert.equal(result.ok, false);
  assert.equal(result.retry.index, 1);
  assert.equal(result.retry.messageId, "sent-id");
  assert.deepEqual(await sendCircleBatch(result.retry, upload), { ok: true, messageId: "sent-id" });
  assert.deepEqual(calls, [["first", undefined], ["second", "sent-id"], ["second", "sent-id"], ["third", "sent-id"]]);
});

test("newest message and file state win when older and recent history overlap", () => {
  assert.deepEqual(mergeCircleRows([{ id: "1" }, { id: "2", body: "old" }], [{ id: "2", body: "edited" }, { id: "3" }]),
    [{ id: "1" }, { id: "2", body: "edited" }, { id: "3" }]);
});

test("drafts use separate keys per room and per account", () => {
  assert.notEqual(threadedDraftKey("a", "room"), threadedDraftKey("a", "other"));
  assert.notEqual(threadedDraftKey("a", "room"), threadedDraftKey("b", "room"));
});

test("a sliding latest page bridges the retained cursor history without dropping an older row", () => {
  const row = (id) => ({ id, createdAt: "2026-01-01T00:00:00.123456Z" });
  assert.deepEqual(shiftedCircleRows([row("1"), row("2"), row("3")], [row("2"), row("3"), row("4")]), [row("1")]);
  assert.deepEqual(shiftedCircleRows([row("3"), row("4")], [row("2"), row("4")]), []);
});
