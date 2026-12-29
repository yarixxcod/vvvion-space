import assert from "node:assert/strict";
import test from "node:test";
import { linkSigns } from "./link-check.ts";

test("ordinary addresses raise nothing", () => {
  for (const url of ["https://example.com/a", "https://www.sberbank.ru/ru", "https://docs.google.com/x", "https://news.google.co.uk/", "https://web.telegram.org/"]) assert.deepEqual(linkSigns(url), [], url);
});
test("odd addresses are named", () => {
  assert.deepEqual(linkSigns("http://example.com/"), ["plain"]);
  assert.deepEqual(linkSigns("https://clck.ru/abc"), ["short"]);
  assert.deepEqual(linkSigns("https://example.com/app.apk?x=1"), ["file"]);
  assert.deepEqual(linkSigns("http://10.1.1.1:8080/"), ["plain", "ip", "port"]);
  assert.ok(linkSigns("https://xn--e1afmkfd.com/").includes("puny"));
  assert.ok(linkSigns("https://sber-bank.login-pay.com/").includes("like"));
  assert.ok(linkSigns("https://g00gle.com/").includes("like"));
  assert.deepEqual(linkSigns("not a link"), []);
});
