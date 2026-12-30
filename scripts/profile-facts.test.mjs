import assert from "node:assert/strict";
import test from "node:test";
import { browserOf, withFacts } from "../src/lib/support-facts.ts";
import { countryList, countryName } from "../src/lib/places/country-name.ts";
import { spentShare } from "../src/lib/social/limit-share.ts";

test("the support sees the browser and the system, not a long line", () => {
  assert.equal(browserOf("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"), "Chrome 143, Android 15");
  assert.equal(browserOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1"), "Safari 18, iOS 18.2");
  assert.equal(browserOf("Mozilla/5.0 (Windows NT 10.0) Chrome/142.0 YaBrowser/25.12 Safari/537.36"), "Yandex 25, Windows");
  assert.equal(browserOf(""), "—");
});
test("the data never cuts the words of the person", () => {
  assert.equal(withFacts("Не работает", "Chrome 143"), "Не работает\n\n—\nChrome 143");
  const long = "а".repeat(3_990);
  assert.equal(withFacts(long, "Chrome 143"), long);
  assert.ok(withFacts("а".repeat(3_000), "б".repeat(3_000)).length <= 4_000);
});
test("a country is kept in Russian and shown in the language of the person", () => {
  assert.equal(countryName("Казахстан", "ru"), "Казахстан");
  assert.equal(countryName("Казахстан", "en"), "Kazakhstan");
  assert.equal(countryName("Нарния", "en"), "Нарния");
  assert.equal(countryName(null, "en"), "");
  assert.ok(countryList("en").some((row) => row.kept === "Казахстан" && row.shown === "Kazakhstan"));
});
test("the ring shows the nearer of the two limits", () => {
  assert.equal(spentShare({ requests: { limit: 50, used: 10 }, tokens: { limit: 100, used: 90 } }), .9);
  assert.equal(spentShare({ requests: { limit: null, used: 10 }, tokens: { limit: null, used: 90 } }), null);
  assert.equal(spentShare({ requests: { limit: 0, used: 0 }, tokens: { limit: null, used: 0 } }), 1);
});
