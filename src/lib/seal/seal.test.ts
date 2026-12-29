import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { filePlace, isSealed, keyIdOf, masterOf, messagePlace, newKey, openBytes, refsOf, sealBytes, unwrapKey, wrapKey } from "./seal.ts";

const master = masterOf(randomBytes(32).toString("base64"))!;

test("the master key is read in both ways of writing, and a short one is refused", () => {
  const raw = randomBytes(32);
  assert.equal(masterOf(raw.toString("hex"))?.print, masterOf(raw.toString("base64"))?.print);
  assert.equal(masterOf(raw.toString("base64url"))?.print, masterOf(raw.toString("base64"))?.print);
  for (const bad of [undefined, "", "secret", raw.subarray(0, 16).toString("base64")]) assert.equal(masterOf(bad), null);
});
test("a sealed message opens only in its own place and only with its own key", () => {
  const { id, key } = newKey(master, "room:1");
  const sealed = sealBytes(id, key, messagePlace("a"), Buffer.from("Привет 🙂"));
  assert.ok(isSealed(sealed));
  assert.equal(keyIdOf(sealed), id);
  assert.ok(!sealed.includes("Привет"));
  assert.equal(openBytes(key, messagePlace("a"), sealed).toString(), "Привет 🙂");
  assert.notEqual(sealed, sealBytes(id, key, messagePlace("a"), Buffer.from("Привет 🙂")));
  assert.throws(() => openBytes(key, messagePlace("b"), sealed));
  assert.throws(() => openBytes(newKey(master, "room:1").key, messagePlace("a"), sealed));
  const at = sealed.length - 6, spoiled = sealed.slice(0, at) + (sealed[at] === "A" ? "B" : "A") + sealed.slice(at + 1);
  assert.throws(() => openBytes(key, messagePlace("a"), spoiled));
});
test("the key of a chat opens with its master key and for its own chat only", () => {
  const { id, key, wrapped } = newKey(master, "room:1");
  assert.ok(unwrapKey(master, "room:1", id, wrapped).equals(key));
  assert.throws(() => unwrapKey(master, "room:2", id, wrapped));
  const next = masterOf(randomBytes(32).toString("hex"))!;
  assert.throws(() => unwrapKey(next, "room:1", id, wrapped));
  assert.ok(unwrapKey(next, "room:1", id, wrapKey(next, "room:1", id, key)).equals(key));
});
test("pieces of a file cannot change places; empty text seals too", () => {
  const { id, key } = newKey(master, "room:1"), bytes = randomBytes(5_000);
  const piece = sealBytes(id, key, filePlace("f", 1), bytes);
  assert.ok(openBytes(key, filePlace("f", 1), piece).equals(bytes));
  assert.throws(() => openBytes(key, filePlace("f", 0), piece));
  assert.equal(openBytes(key, messagePlace("a"), sealBytes(id, key, messagePlace("a"), Buffer.alloc(0))).length, 0);
});
test("the words of a person are never taken for a seal, and the refs name links and shared files", () => {
  for (const plain of ["vvs1. привет", "vvs1.abc.def", "", null, undefined]) assert.equal(isSealed(plain), false);
  assert.deepEqual(refsOf("Смотри https://a.b и ⟦mega:6F9619FF-8B86-D011-B42D-00CF4FC964FF⟧"), ["link", "mega:6f9619ff-8b86-d011-b42d-00cf4fc964ff"]);
  assert.deepEqual(refsOf("просто слова"), []);
});
