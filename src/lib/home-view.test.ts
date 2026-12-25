import assert from "node:assert/strict";
import test from "node:test";
import { newcomer } from "./home-view.ts";

const phone = "Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile";

test("the start page is for browser visitors without a session", () => {
  assert.equal(newcomer(null, phone), true);
  assert.equal(newcomer("vvvion_lang=en; vvvion_guest=x", phone), true);
  assert.equal(newcomer("__Host-grok-auth.session_token=abc", phone), false);
  assert.equal(newcomer("vvvion_app=1", phone), false);
  assert.equal(newcomer(null, `${phone} vvvionApp/4.0.5`), false);
  assert.equal(newcomer(null, "Mozilla/5.0 (Windows NT 10.0) VVVionDesktop/0.6.0"), false);
});
