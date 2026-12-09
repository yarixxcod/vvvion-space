import "./check-tanstack-security.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import cspReport, { summarizeCspReport } from "../server/middleware/05-csp-report.ts";
import { authRatePolicy } from "../src/lib/security/request-rate-policy.ts";
import { createHeadInjector } from "./grok-pwa-shared.mjs";

test("production injector never adds or retains Grok remote JavaScript", () => {
  const html = '<html><head><meta name="grok-project-id" content="old"><script src="https://grok.com/grok-app-builder/extensions.js" defer></script></head>';
  const injector = createHeadInjector({ firstParty: true, projectId: "example", creator: "test", creatorId: "123", host: "vvvion.space" });
  const result = Buffer.concat([...injector.push(html.slice(0, 85)), ...injector.push(html.slice(85)), ...injector.flush()]).toString();
  assert.doesNotMatch(result, /grok-app-builder\/extensions|grok-project-id|grok:app_id|x:creator|og.grok.me|__grok/);
  assert.match(result, /href="\/manifest.webmanifest"/);
  assert.match(result, /https:\/\/vvvion.space\/og.jpg/);

});
test("CSP reporting accepts both browser formats without recording raw URLs, source or sampled content", () => {
  const payload = { "csp-report": { "effective-directive": "script-src-elem", "blocked-uri": "https://x.test/private?token=abc", "script-sample": "secret" } };
  assert.deepEqual(summarizeCspReport(payload), [{ directive: "script-src-elem", source: "other" }]);
  assert.deepEqual(summarizeCspReport([{ type: "csp-violation", body: { effectiveDirective: "style-src-attr", blockedURL: "inline" } }]), [{ directive: "style-src-attr", source: "inline" }]);
  assert.deepEqual(summarizeCspReport([{ type: "csp-violation", body: { effectiveDirective: "untrusted input" } }]), []);
});
test("CSP endpoint bounds body and only accepts reports using POST", async () => {
  const url = new URL("https://example.test/api/security/csp-report");
  const call = (init) => cspReport({ url, req: new Request(url, init) }, () => assert.fail("unexpected next"));
  assert.equal((await call()).status, 405);
  assert.equal((await call({ method: "POST", body: "{}" })).status, 415);
  const headers = { "content-type": "application/reports+json" };
  assert.equal((await call({ method: "POST", headers, body: "[]".padEnd(17_000) })).status, 400);
  assert.equal((await call({ method: "POST", headers, body: "[]" })).status, 204);
});
test("auth limits separate sign-in, sign-up, QR polling, and recovery; unknown paths share one bucket", () => {
  const lane = (path, method = "POST") => authRatePolicy("https://example.test/api/auth" + path, method);
  assert.equal(lane("/sign-in/%65mail/").lane, "password-login");
  assert.equal(lane("/sign-up/email").lane, "signup");
  assert.equal(lane("/reset-password").lane, "recovery");
  assert.ok(lane("/desktop-qr/poll").limit > lane("/desktop-qr/start").limit);
  assert.deepEqual(lane("/random1"), lane("/random2"));
  assert.equal(lane("/get-session", "GET").lane, "session-read");
});
test("security.txt names the canonical address and has a valid expiration", async () => {
  const security = await readFile(new URL("../public/.well-known/security.txt", import.meta.url), "utf8");
  assert.match(security, /^Canonical: https:\/\/vvvion\.space\/\.well-known\/security\.txt$/m);
  assert.match(security, /^Contact: https:\/\/vvvion\.space\/security-disclosure\.html$/m);
  assert.ok(Date.parse(security.match(/^Expires: (.+)$/m)[1]) > 0);
});
