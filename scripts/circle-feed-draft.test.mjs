import assert from "node:assert/strict";
import test from "node:test";
import { createPostDraftStore, EMPTY_POST_DRAFT } from "../src/components/yaronetic/feed-draft.ts";

test("post draft preserves text, files and sources for a reopened editor in the same account", () => {
  const store = createPostDraftStore();
  store.activate("alex");
  const scope = store.scope("alex");
  const attachment = new File(["private fixture"], "draft.txt");
  const draft = {
    value: "Private draft",
    files: [attachment],
    clips: [{ id: "clip-fixture", title: "Clip" }],
    megas: [{ id: "file-fixture", name: "External file" }],
  };
  store.update("alex", scope, () => draft);
  store.activate("alex");
  assert.deepEqual(store.read("alex").draft, draft);
  assert.equal(store.read("alex").draft.files[0], attachment);
  assert.equal(store.read("bea").draft, EMPTY_POST_DRAFT);
  store.activate("bea");
  assert.equal(store.read("bea").draft, EMPTY_POST_DRAFT);
  store.activate("alex");
  store.update("alex", scope, () => draft);
  assert.equal(store.read("alex").draft, EMPTY_POST_DRAFT, "stale callback cannot resurrect private content");
});

test("a failed or superseded upload does not clear a newer edit; a current successful upload does", () => {
  const store = createPostDraftStore();
  store.activate("alex");
  const scope = store.scope("alex");
  const saved = { ...EMPTY_POST_DRAFT, value: "Draft" };
  const later = { ...saved, value: "Later edit" };
  store.update("alex", scope, () => saved);
  const failed = store.start("alex", scope, saved);
  assert.ok(failed);
  assert.equal(store.start("alex", scope, saved), null, "second mount cannot double-submit");
  assert.equal(store.finish("alex", failed, false), false);
  assert.equal(store.read("alex").draft, saved);

  const stale = store.start("alex", scope, saved);
  assert.ok(stale);
  store.update("alex", scope, () => later);
  assert.equal(store.finish("alex", stale, true), false);
  assert.equal(store.read("alex").draft, later);

  const current = store.start("alex", scope, later);
  assert.ok(current);
  assert.equal(store.finish("alex", current, true), true);
  assert.equal(store.read("alex").draft, EMPTY_POST_DRAFT);
});

test("logout invalidates a pending upload and scrubs its snapshot", () => {
  const store = createPostDraftStore();
  store.activate("alex");
  const scope = store.scope("alex");
  const saved = { ...EMPTY_POST_DRAFT, value: "Private" };
  store.update("alex", scope, () => saved);
  const pending = store.start("alex", scope, saved);
  assert.ok(pending);
  store.activate(null);
  store.activate("alex");
  assert.equal(store.finish("alex", pending, true), false);
  assert.equal(store.read("alex").draft, EMPTY_POST_DRAFT);
});
