import assert from "node:assert/strict";
import { test } from "node:test";
import { PULL_ENOUGH, pullable, pullOf } from "./pull-refresh.ts";

test("a pull gets heavier and never runs away", () => {
  assert.equal(pullOf(-20), 0);
  assert.ok(pullOf(100) < 100 && pullOf(400) <= 132);
  assert.ok(pullOf(160) >= PULL_ENOUGH, "a usual swipe is enough");
});
test("Forge and games keep their own gestures", () => {
  for (const path of ["/forge", "/play/2048", "/login"]) assert.equal(pullable(path), false, path);
  for (const path of ["/projects", "/circle", "/wallet", "/"]) assert.equal(pullable(path), true, path);
});
