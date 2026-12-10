import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHAT_DRAFT_MAX_LENGTH, clearDraftIfUnchanged, clearOwnerDrafts, draftKey,
  focusDraft, readDraft, readDraftFocus, resumeDraftContext, writeDraft,
} from "../src/lib/ai/drafts.ts";

function memory() {
  const items = new Map();
  return {
    get length() { return items.size; },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
}

test("persists exact unsent text by account and chat without colliding with guest or new chat", () => {
  const store = memory();
  assert.notEqual(draftKey("guest", "new"), draftKey(null, null));
  writeDraft(null, null, " Guest   ", store);
  writeDraft("alice", "one", " Alice one\n", store);
  writeDraft("alice", "two", "Alice two", store);
  writeDraft("bob", "one", "Bob one", store);
  assert.equal(readDraft("alice", "one", store), " Alice one\n");
  assert.equal(readDraft("alice", "two", store), "Alice two");
  assert.equal(readDraft("bob", "one", store), "Bob one");
  assert.equal(readDraft(null, null, store), " Guest   ");
  assert.equal(readDraft(null, "one", store), "");
  assert.equal(readDraft("alice", null, store), "");
});

test("startup restores an existing draft's chat or a new composer; a valid link takes precedence", () => {
  const store = memory();
  const chats = [{ id: "old" }, { id: "latest" }];
  writeDraft("alice", "old", "Keep me", store);
  assert.equal(resumeDraftContext("alice", chats, undefined, store), "old");
  assert.equal(resumeDraftContext("alice", chats, "latest", store), undefined);
  assert.equal(resumeDraftContext("alice", [{ id: "latest" }], undefined, store), undefined);
  writeDraft("alice", null, "Not sent yet", store);
  assert.equal(resumeDraftContext("alice", chats, undefined, store), null);
  assert.equal(resumeDraftContext("bob", chats, undefined, store), undefined);
  assert.equal(resumeDraftContext("alice", chats, "latest", store), undefined);
});

test("clearing a successful send only touches exactly matching text in the original scope", () => {
  const store = memory();
  writeDraft("alice", "old", " same ", store);
  writeDraft("alice", "newer", " same ", store);
  assert.equal(clearDraftIfUnchanged("alice", "old", "same", store), false);
  assert.equal(clearDraftIfUnchanged("alice", "old", " same ", store), true);
  assert.equal(readDraft("alice", "newer", store), " same ");
  assert.equal(readDraftFocus("alice", store), "newer");
  writeDraft("alice", "newer", "the user edited", store);
  assert.equal(clearDraftIfUnchanged("alice", "newer", " same ", store), false);
  assert.equal(readDraft("alice", "newer", store), "the user edited");
});

test("focus follows a selected nonempty draft and removing a deleted chat does not clear another", () => {
  const store = memory();
  writeDraft("alice", "one", "first", store);
  writeDraft("alice", "two", "second", store);
  focusDraft("alice", "one", store);
  writeDraft("alice", "two", "", store);
  assert.equal(readDraftFocus("alice", store), "one");
  writeDraft("alice", "one", "", store);
  assert.equal(readDraftFocus("alice", store), undefined);
});

test("bounded text, plausible legacy account data only, and scoped local cleanup", () => {
  const store = memory();
  store.setItem("vv-draft-v1:guest:new", "unverified old draft");
  store.setItem("vv-draft-v1:alice:new", "previous account draft");
  assert.equal(readDraft(null, null, store), "");
  assert.equal(readDraft("alice", null, store), "previous account draft");
  writeDraft("alice", "one", "x".repeat(CHAT_DRAFT_MAX_LENGTH + 1), store);
  writeDraft("bobby", "one", "other account", store);
  assert.equal(readDraft("alice", "one", store).length, CHAT_DRAFT_MAX_LENGTH);
  clearOwnerDrafts("alice", store);
  assert.equal(readDraft("alice", null, store), "");
  assert.equal(readDraft("alice", "one", store), "");
  assert.equal(readDraftFocus("alice", store), undefined);
  assert.equal(readDraft("bobby", "one", store), "other account");
});

test("private-mode storage failures are safe and do not throw", () => {
  const denied = () => { throw new Error("denied"); };
  const store = { getItem: denied, setItem: denied, removeItem: denied };
  assert.equal(writeDraft(null, null, "text", store), false);
  assert.equal(readDraft(null, null, store), "");
  assert.equal(readDraftFocus(null, store), undefined);
});
