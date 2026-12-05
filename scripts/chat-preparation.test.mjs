import assert from "node:assert/strict";
import test from "node:test";
import { editUserTurn, finishUnstartedReply, waitForChatPreparation } from "../src/lib/ai/chat-preparation.ts";

const image = { id: "image", name: "photo.jpg", kind: "image", mime: "image/jpeg", dataUrl: "data:image/jpeg;base64,AA" };
const file = { id: "file", name: "notes.txt", kind: "text", mime: "text/plain", text: "Attached context" };
const userTurn = { id: "u", role: "user", content: "Original", createdAt: 10, files: [image, file], image: false, web: true, ask: true, scenario: true, praised: true };
const unfinished = { id: "a", role: "assistant", content: "", createdAt: 11, live: true };
const chat = { id: "c", title: "Draft", createdAt: 10, updatedAt: 10, messages: [userTurn, unfinished] };

test("stopping cancels preparation without waiting for a pending local or cloud write", async () => {
  const controller = new AbortController();
  let rejectLate;
  const write = new Promise((_, reject) => { rejectLate = reject; });
  const prep = waitForChatPreparation(write, controller.signal);
  controller.abort();
  assert.deepEqual(await prep, { status: "stopped" });
  rejectLate(new Error("storage failed too late"));
  await new Promise((resolve) => setImmediate(resolve)); // no late unhandled rejection
});

test("an already aborted operation can't become a new streaming request", async () => {
  const signal = AbortSignal.abort();
  assert.deepEqual(await waitForChatPreparation(Promise.resolve(), signal), { status: "stopped" });
});

test("successful preparation and a persistence rejection are distinguishable", async () => {
  const { signal } = new AbortController();
  assert.deepEqual(await waitForChatPreparation(Promise.resolve(), signal), { status: "ready" });
  const cause = new Error("quota exceeded");
  assert.deepEqual(await waitForChatPreparation(Promise.reject(cause), signal), { status: "failed", cause });
});

test("pre-stream stop and save error are durable terminal turns, not live ghosts", () => {
  const stopped = finishUnstartedReply(chat, "a", "stopped", 10);
  assert.equal(stopped.updatedAt, 11);
  assert.equal(stopped.messages[0], userTurn);
  assert.equal(stopped.messages[1].stopped, true);
  assert.equal(stopped.messages[1].live, undefined);
  assert.equal(stopped.messages[1].error, undefined);
  const failed = finishUnstartedReply(chat, "a", { error: "Local history is full" }, 20);
  assert.equal(failed.messages[1].error, "Local history is full");
  assert.equal(failed.messages[1].live, undefined);
  assert.equal(failed.messages[1].stopped, undefined);
  assert.equal(chat.messages[1].live, true);
});

test("editing won't substitute unrelated composer uploads or lose original image, file, and flags", () => {
  const edited = editUserTurn(userTurn, " Fixed prompt ");
  assert.deepEqual(edited, { ...userTurn, content: "Fixed prompt", praised: undefined });
  assert.equal(edited.files, userTurn.files);
  assert.equal(editUserTurn(userTurn, " ").content, "");
  assert.equal(editUserTurn(unfinished, "No"), null);
  assert.equal(editUserTurn({ ...userTurn, files: [] }, " "), null);
});
