import { test } from "node:test";
import assert from "node:assert/strict";
import { asRelay, asSignals, callNote } from "./core.ts";

test("a call leaves a readable note", () => {
  assert.equal(callNote(false, "done", 192), "📞 Звонок, 3:12");
  assert.equal(callNote(true, "done", 3_605), "📹 Видеозвонок, 1:00:05");
  assert.equal(callNote(true, "missed", 0), "📹 Пропущенный видеозвонок");
  assert.equal(callNote(false, "declined", 0), "📞 Звонок отклонён");
});
test("only the parts of a connection pass", () => {
  assert.deepEqual(asSignals([{ kind: "offer", payload: { type: "x", sdp: "v=0\r\n", extra: 1 } }]), [{ kind: "offer", payload: { type: "offer", sdp: "v=0\r\n" } }]);
  assert.deepEqual(asSignals([{ kind: "ice", payload: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 } }])[0]!.payload, { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 });
  for (const bad of [[], [{ kind: "offer", payload: { sdp: "<script>" } }], [{ kind: "run", payload: {} }], [{ kind: "ice", payload: { candidate: "x".repeat(601) } }]]) assert.throws(() => asSignals(bad));
});
test("the relay is an address and a secret, never a link", () => {
  assert.deepEqual(asRelay({ kind: "turn", address: "turn:turn.example.com", secret: "0123456789abcdef" }), { kind: "turn", address: "turn.example.com:3478", secret: "0123456789abcdef" });
  assert.throws(() => asRelay({ kind: "turn", address: "https://example.com/x", secret: "0123456789abcdef" }));
  assert.throws(() => asRelay({ kind: "cloudflare", address: "short", secret: "x" }));
});
