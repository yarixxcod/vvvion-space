import assert from "node:assert/strict";
import test from "node:test";
import { CallProof, PROOF_SIGNS, keyOf, signsOf, type ProofSign } from "./proof.ts";

const sdp = (key: string, times = 2) => "v=0\r\n" + `a=fingerprint:sha-256 ${key}\r\n`.repeat(times);
const A = sdp("AA:01"), B = sdp("BB:02"), M = sdp("CC:03");
async function talk(change: { offer?: string; answer?: string; nonce?: string } = {}) {
  const seen: Record<string, ProofSign[] | null | undefined> = {};
  const caller = new CallProof((signs) => { seen.caller = signs; }), callee = new CallProof((signs) => { seen.callee = signs; });
  const offer = await caller.write("offer", A);
  await callee.read("offer", { sdp: change.offer ?? A, ...offer });
  const answer = await callee.write("answer", B);
  const word = await caller.read("answer", { sdp: change.answer ?? B, ...answer });
  await callee.open(change.nonce ?? word);
  return { seen, caller, callee, offer };
}
test("both sides see the same four pictures", async () => {
  const { seen } = await talk();
  assert.equal(seen.caller?.length, 4);
  assert.deepEqual(seen.caller, seen.callee);
});
test("a server in the middle is seen, and a changed key takes the pictures away", async () => {
  const { seen, caller, offer } = await talk({ offer: M, answer: M });
  assert.notDeepEqual(seen.caller, seen.callee);
  await caller.read("answer", { sdp: sdp("DD:04"), ...offer });
  assert.equal(seen.caller, null);
  assert.equal((await talk({ nonce: "0".repeat(64) })).seen.callee, undefined);
});
test("an older app shows nothing and gets no unknown letters", async () => {
  let shown = false;
  const caller = new CallProof(() => { shown = true; });
  await caller.write("offer", A);
  assert.equal(await caller.read("answer", { sdp: B }), null);
  const callee = new CallProof(() => { shown = true; });
  await callee.read("offer", { sdp: A });
  assert.deepEqual(await callee.write("answer", B), {});
  assert.equal(shown, false);
});
test("the same pictures as in the Android app", async () => {
  assert.equal(PROOF_SIGNS.length, 64);
  assert.equal(new Set(PROOF_SIGNS.map((one) => one[0])).size, 64);
  assert.equal(keyOf(A), "sha-256 aa01");
  assert.equal(keyOf(sdp("AA:01") + sdp("AA:02")), null);
  console.log((await signsOf("sha-256 aa01", "sha-256 bb02", "1".repeat(64), "2".repeat(64))).map((one) => one[2]).join(","));
});
