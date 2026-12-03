import assert from "node:assert/strict";
import { test } from "node:test";
import { androidShellFrom, androidShellPath, notifyAndroidRoute } from "./android-shell.ts";

test("requires an Android product token and the exact shell marker", () => {
  assert.equal(androidShellFrom("Mozilla VVVionAndroid/3.0.8 VVVionShell/1"), true);
  assert.equal(androidShellFrom("vvvionApp/3.0 VVVionShell/1"), true);
  for (const ua of ["Mozilla", "VVVionDesktop/0.4.4 VVVionShell/1", "VVVionAndroid/3.0.8", "VVVionAndroid/3.0.8 VVVionShell/10"]) {
    assert.equal(androidShellFrom(ua), false);
  }
});

test("native navigation only accepts same-site page paths", () => {
  assert.equal(androidShellPath("/?place=services&svc=calendar"), "/?place=services&svc=calendar");
  for (const path of [null, "https://vvvion.space/", "//example.org", "/\\example.org", "/%2fexample.org", "/chat/%", "/c/../api/chat", "/%61pi/chat", "/v1/models"]) {
    assert.equal(androidShellPath(path), null);
  }
});

test("route callbacks tolerate unavailable native bridges", () => {
  assert.equal(notifyAndroidRoute(undefined, "/", "VVVion"), false);
  assert.equal(notifyAndroidRoute({ routeChanged() { throw Error("closed"); } }, "/", "VVVion"), false);
  let args: string[] = [];
  assert.equal(notifyAndroidRoute({ routeChanged(...value) { args = value; } }, "/?place=feed", "Лента"), true);
  assert.deepEqual(args, ["/?place=feed", "Лента"]);
});
