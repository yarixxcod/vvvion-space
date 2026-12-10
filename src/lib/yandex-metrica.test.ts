import test from "node:test";
import assert from "node:assert/strict";
import { MAIN_ORIGIN } from "./site-hosts.ts";
import { METRICA_FRAME_PATH, metricaCounterId, metricaFrameUrl, metricaHost } from "./yandex-metrica.ts";
import { metricaFrame } from "./yandex-metrica-frame.server.ts";

const valid = "123456789";
const iframeHeaders = new Headers({
  "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin",
});

test("Metrica is off unless the runtime counter is a positive decimal UInt32", () => {
  for (const input of [undefined, "", "0", "0123", "-1", "123e5", " 123", "1.2", "4294967296", "1;alert(1)"]) {
    assert.equal(metricaCounterId(input), undefined);
  }
  assert.equal(metricaCounterId(valid), 123456789);
});

test("frame mounted only with exact opt-in, canonical HTTPS and a fixed public path", () => {
  const page = "/ai-bench";
  assert.equal(metricaFrameUrl(MAIN_ORIGIN, page, "allow"), METRICA_FRAME_PATH + "?page=%2Fai-bench");
  for (const choice of [null, "deny", "pending", "true"]) assert.equal(metricaFrameUrl(MAIN_ORIGIN, page, choice), undefined);
  for (const origin of ["http://vvvion.space", "https://www.vvvion.space", "https://rus.vvvion.space", "https://backend.vvvion.space"]) {
    assert.equal(metricaFrameUrl(origin, page, "allow"), undefined);
  }
  for (const path of ["/", "/login", "/api/auth/callback", "/c/messages", "/s/shared", "/about?secret=1", "/legal#private"]) {
    assert.equal(metricaFrameUrl(MAIN_ORIGIN, path, "allow"), undefined);
  }
  assert.equal(metricaHost("vvvion.space", "Mozilla/5.0 vvvionApp/4.0.2"), false);
  assert.equal(metricaHost("vvvion.space", "Mozilla/5.0 VVVionDesktop/0.4.4"), false);
});

test("frame is not available in other modes, origins, mirrors, methods or with arbitrary query", () => {
  const url = new URL(MAIN_ORIGIN + METRICA_FRAME_PATH + "?page=%2Fabout");
  const req = { method: "GET", headers: iframeHeaders };
  for (const response of [
    metricaFrame({ url, req }, undefined, false),
    metricaFrame({ url, req }, valid, true),
    metricaFrame({ url, req: { ...req, method: "POST" } }, valid, false),
    metricaFrame({ url, req: { ...req, headers: new Headers() } }, valid, false),
    metricaFrame({ url: new URL(url.href.replace("vvvion.space", "rus.vvvion.space")), req }, valid, false),
    metricaFrame({ url: new URL(url.href.replace("about", "login")), req }, valid, false),
    metricaFrame({ url: new URL(url.href + "&private=token"), req }, valid, false),
  ]) {
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("a frame loads exactly one deferred hit for the public URL inside a narrow sandbox", async () => {
  const event = { url: new URL(MAIN_ORIGIN + METRICA_FRAME_PATH + "?page=%2Fabout"),
    req: { method: "GET", headers: iframeHeaders } };
  const result = metricaFrame(event, valid, false);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("referrer-policy"), "no-referrer");
  assert.equal(result.headers.get("set-cookie"), null);
  const csp = result.headers.get("content-security-policy") || "";
  const nonce = csp.match(/'nonce-([A-Za-z0-9_-]+)'/)?.[1];
  assert.ok(nonce);
  assert.match(csp, /sandbox allow-scripts;/);
  assert.match(csp, /frame-ancestors https:\/\/vvvion\.space;/);
  assert.match(csp, /connect-src https:\/\/mc\.yandex\.ru https:\/\/mc\.yandex\.com;/);
  assert.doesNotMatch(csp, /allow-same-origin|unsafe-inline|yastatic|script-src 'self'/);
  const html = await result.text();
  assert.ok(html.includes('<script nonce="' + nonce + '">'));
  assert.ok(html.includes('"defer":true'));
  for (const flag of ["clickmap", "trackLinks", "webvisor", "ecommerce", "sendTitle", "trackHash"]) assert.ok(html.includes('"' + flag + '":false'));
  assert.equal((html.match(/,"hit",/g) || []).length, 1);
  assert.ok(html.includes('123456789,"hit","https://vvvion.space/about"'));
  assert.ok(!html.includes("private="));
});
