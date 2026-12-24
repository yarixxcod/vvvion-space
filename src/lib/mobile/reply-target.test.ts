import assert from "node:assert/strict";
import test from "node:test";
import { replyTarget } from "./reply-target.ts";

test("only a room or a saved chat can be answered from a notification", () => {
  assert.deepEqual(replyTarget("/messages/room-12345"), { kind: "room", id: "room-12345" });
  assert.deepEqual(replyTarget("/?chat=0f8fad5b-d9cb"), { kind: "chat", id: "0f8fad5b-d9cb" });
  for (const bad of ["/messages/x", "/messages/room-12345/../a", "/?chat=abc&x=1", "https://evil.test/messages/room-12345", "/c/shop", "", null, 5])
    assert.equal(replyTarget(bad), null);
});
