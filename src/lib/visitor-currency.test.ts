import assert from "node:assert/strict";
import test from "node:test";
import { about, currencyOf, currencyOfLang, currencyOfZone, money, sample } from "./visitor-currency.ts";

test("the currency follows the country", () => {
  assert.deepEqual(["KZ", "RU", "BY", "UZ", "KG", "DE", "GB", "US", "BR"].map(currencyOf), ["KZT", "RUB", "BYN", "UZS", "KGS", "EUR", "GBP", "USD", "USD"]);
  assert.deepEqual([undefined, null, "", "kz", "K1"].map(currencyOf), [null, null, null, null, null]);
});

test("an unknown country falls back to the browser's clock, then to the language", () => {
  assert.equal(currencyOfZone("Asia/Almaty"), "KZT");
  assert.equal(currencyOfZone("Asia/Omsk"), "RUB");
  assert.equal(currencyOfZone("Europe/Berlin"), "EUR");
  assert.equal(currencyOfZone("Etc/UTC"), null);
  assert.equal(currencyOfLang("kk"), "KZT");
});

test("amounts are written the way the currency is", () => {
  assert.equal(money(19_800_000, "KZT"), "19\u00a0800\u00a0000\u00a0₸");
  assert.equal(money(45_100, "USD"), "$45,100");
  assert.equal(money(3.1, "USD"), "$3.10");
  assert.equal(money(8.5, "BYN"), "8,50\u00a0Br");
  assert.equal(sample(1_350_000, "KZT") % 50_000, 0);
  assert.deepEqual([about(3.127), about(47.6), about(1_527), about(39_480)], [3.1, 48, 1_500, 39_000]);
});
