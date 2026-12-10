import assert from "node:assert/strict";
import test from "node:test";
import { GOOGLE_CALLBACK, googleAudience, googleCanonicalRequest, googleClaims, googleEmailAllowed } from "./google-oidc-policy.ts";

test("Google only accepts HTTPS apex and its own browser POST origin", () => {
  const canonical = { url: GOOGLE_CALLBACK, method: "GET", origin: null, mirrored: false };
  assert.equal(googleCanonicalRequest(canonical), true);
  assert.equal(googleCanonicalRequest({ ...canonical, mirrored: true }), false);
  for (const url of ["https://rus.vvvion.space", "https://backend.vvvion.space", "http://vvvion.space"]) {
    assert.equal(googleCanonicalRequest({ ...canonical, url }), false);
  }
  assert.equal(googleCanonicalRequest({ ...canonical, method: "POST", origin: "https://rus.vvvion.space" }), false);
  assert.equal(googleCanonicalRequest({ ...canonical, method: "POST", origin: null }), false);
  assert.equal(googleCanonicalRequest({ ...canonical, method: "POST", origin: "https://vvvion.space" }), true);
});

test("validated Google claims require a verified mailbox, subject, nonce, and matching authorized party", () => {
  const payload = { sub: "123", email: "Owner@example.org", email_verified: true, nonce: "challenge", azp: "client" };
  assert.deepEqual(googleClaims(payload, "challenge", "client"), { subject: "123", email: "owner@example.org", name: "owner" });
  for (const changes of [{ nonce: "stale" }, { azp: "another-client" }, { email_verified: false }, { email_verified: "true" }, { email: "invalid" }, { sub: "" }]) {
    assert.equal(googleClaims({ ...payload, ...changes }, "challenge", "client"), null);
  }
});

test("credentials never make Google public on their own; an explicit pilot remains restricted", () => {
  assert.equal(googleAudience(undefined, false), null);
  assert.equal(googleAudience("", false), null);
  assert.equal(googleAudience("*@example.org", true), null);
  assert.equal(googleAudience("tester@example.org,", true), null);
  const pilot = googleAudience(" Tester@example.org,second@example.net ", true);
  assert.ok(pilot);
  assert.equal(googleEmailAllowed(pilot, "tester@example.org"), true);
  assert.equal(googleEmailAllowed(pilot, "outsider@example.org"), false);
  assert.equal(googleAudience(undefined, true)?.mode, "public");
});
