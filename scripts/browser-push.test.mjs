import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { createECDH } from "node:crypto";
import webPush from "web-push";
import { browserPushKey, chromePushEndpoint } from "../src/lib/social/browser-push-policy.ts";

test("accepts current and older Chrome endpoints only", () => {
  for (const path of ["wp/token_22:Ab-", "fcm/send/token_22:Ab-"]) {
    const endpoint = `https://fcm.googleapis.com/${path}`;
    assert.equal(chromePushEndpoint(endpoint), endpoint);
  }
  for (const endpoint of [
    "https://fcm.googleapis.com.evil.net/wp/id", "http://fcm.googleapis.com/wp/id",
    "https://fcm.googleapis.com/wp/id\n", "https://fcm.googleapis.com:443/wp/id",
    "https://fcm.googleapis.com/wp/id?redirect=no", "https://fcm.googleapis.com/wp/../elsewhere",
    "https://elsewhere.example/wp/id", "https://evil.example@fcm.googleapis.com/wp/id",
  ]) assert.equal(chromePushEndpoint(endpoint), null, endpoint);
  assert.equal(browserPushKey("a".repeat(22), 16), "a".repeat(22));
  assert.equal(browserPushKey("a".repeat(22) + "=", 16), null);
});

test("library encrypts a payload for modern Chrome with a VAPID signature, without Android credentials", () => {
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const endpoint = chromePushEndpoint("https://fcm.googleapis.com/wp/design-test");
  const output = webPush.generateRequestDetails({
    endpoint,
    keys: { p256dh: browser.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") },
  }, "Generic notification", {
    contentEncoding: "aes128gcm",
    vapidDetails: { ...webPush.generateVAPIDKeys(), subject: "mailto:vvvion.space@mail.ru" },
  });
  assert.equal(output.headers["Content-Encoding"], "aes128gcm");
  assert.match(output.headers.Authorization, /^vapid t=/);
  assert.ok(!output.body.includes("Generic notification"));
});

test("browser service worker shows notifications and stays on its exact mirror origin on click", async () => {
  const Worker = new Map();
  const shown = [];
  const opened = [];
  const self = {
    location: { origin: "https://rus.vvvion.space" },
    addEventListener(name, fn) { Worker.set(name, fn); },
    registration: { async showNotification(title, opts) { shown.push([title, opts]); } },
    clients: { async matchAll() { return []; }, async openWindow(target) { opened.push(target); } },
  };
  runInNewContext(await readFile(new URL("../public/sw.js", import.meta.url), "utf8"), { self, URL });
  let wait;
  Worker.get("push")({
    data: { json: () => ({ id: "ai:foo", body: "Ответ готов", url: "/?chat=foo" }) },
    waitUntil(promise) { wait = promise; },
  });
  await wait;
  assert.equal(shown[0][0], "VVVion");
  assert.equal(shown[0][1].tag, "vvvion-browser:ai:foo");
  for (const target of [shown[0][1].data.target, "//untrusted.example"]) {
    Worker.get("notificationclick")({
      notification: { tag: "vvvion-browser:ai:foo", data: { target }, close() {} },
      waitUntil(promise) { wait = promise; },
    });
    await wait;
  }
  assert.deepEqual(opened, ["https://rus.vvvion.space/?chat=foo", "https://rus.vvvion.space/"]);
});
