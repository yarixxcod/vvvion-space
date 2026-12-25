import assert from "node:assert/strict";
import test from "node:test";
import { androidUserAgent, desktopUserAgent, windowsShellFrom, appVersionAtLeast } from "./desktop-shell.ts";

test("windows client token is a product, not a substring", () => {
  assert.equal(desktopUserAgent("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 VVVionDesktop/0.2.2"), true);
  assert.equal(desktopUserAgent("VVVionDesktop/1"), true);
  assert.equal(desktopUserAgent("VVVionDesktop/10.4.2-beta Edg/120"), true);
  assert.equal(desktopUserAgent("Mozilla/5.0"), false);
  assert.equal(desktopUserAgent("notVVVionDesktop/0.2.2"), false);
  assert.equal(desktopUserAgent("VVVionDesktop/"), false);
  assert.equal(desktopUserAgent("VVVionDesktop/beta"), false);
});

test("android webview is not the windows shell", () => {
  assert.equal(androidUserAgent("Mozilla/5.0 vvvionApp/3.0.7"), true);
  assert.equal(windowsShellFrom("Mozilla/5.0 vvvionApp/3.0.7 VVVionDesktop/0.2.2"), false);
  assert.equal(windowsShellFrom("Mozilla/5.0"), false);
  assert.equal(windowsShellFrom("Mozilla/5.0", { isDesktop: true, platform: "windows" }), true);
  assert.equal(windowsShellFrom("Mozilla/5.0", { isDesktop: true, platform: "linux" }), true);
  assert.equal(windowsShellFrom("Mozilla/5.0", { isDesktop: true, platform: "macos" }), false);
  assert.equal(windowsShellFrom("Mozilla/5.0 vvvionApp/1", { isDesktop: true, platform: "windows" }), false);
});

test("the app version decides who asks for a file", () => {
  const agent = (version: string) => `Mozilla/5.0 (Linux; Android 15) Chrome/141.0 vvvionApp/3.0 VVVionAndroid/${version}`;
  for (const version of ["4.0.5", "4.0.6", "4.1", "5.0.0"]) assert.equal(appVersionAtLeast(4, 0, 5, agent(version)), true, version);
  for (const version of ["4.0.4", "3.9.9", "4.0"]) assert.equal(appVersionAtLeast(4, 0, 5, agent(version)), false, version);
  assert.equal(appVersionAtLeast(4, 0, 5, "Mozilla/5.0 Chrome/141.0"), false);
});
