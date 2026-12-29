import assert from "node:assert/strict";
import test from "node:test";
import { base32, codeAt, newSecret, otpAddress, slotOf, slotOfCode, unbase32 } from "./totp.ts";

// RFC 6238, appendix B: the last six of the eight digits.
const secret = base32(Buffer.from("12345678901234567890"));
test("codes match the examples of the standard", () => {
  for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]] as const) assert.equal(codeAt(secret, slotOf(seconds * 1000)), code);
});
test("base32 goes there and back", () => {
  assert.equal(secret, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  const made = newSecret();
  assert.equal(made.length, 32);
  assert.equal(base32(unbase32(made)), made);
  assert.throws(() => unbase32("0189"));
});
test("a clock may be thirty seconds away, not more", () => {
  const now = 1_800_000_000_000, slot = slotOf(now);
  assert.equal(slotOfCode(secret, codeAt(secret, slot), now), slot);
  assert.equal(slotOfCode(secret, codeAt(secret, slot - 1), now), slot - 1);
  assert.equal(slotOfCode(secret, codeAt(secret, slot - 3), now), null);
  assert.equal(slotOfCode(secret, "12345", now), null);
  assert.match(otpAddress(secret, "a+b@x.io"), /^otpauth:\/\/totp\/VVVion:a%2Bb%40x\.io\?secret=GEZ/);
});
