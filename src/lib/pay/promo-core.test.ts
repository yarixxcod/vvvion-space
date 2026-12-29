import test from "node:test";
import assert from "node:assert/strict";
import { friendCode, promoBonus, promoCode, promoGift, promoRefusal, type PromoRule } from "./promo-core.ts";

const rule: PromoRule = { kind: "bonus", amount: 20, enabled: true, startsAt: 100, endsAt: 1_000, maxUses: 2, uses: 0, freshOnly: false };

test("a code is read however it was typed", () => {
  assert.equal(promoCode(" new–year 26 "), "NEW-YEAR26");
  assert.equal(promoCode("зима"), "ЗИМА");
  assert.equal(promoCode("ab"), "");
  assert.equal(promoCode("a<b>c"), "");
  assert.equal(promoCode(5), "");
});
test("a friend's code is taken from the link too", () => {
  assert.equal(friendCode("https://vvvion.space/r/t6cfbw5y"), "t6cfbw5y");
  assert.equal(friendCode("T6CFBW5Y"), "t6cfbw5y");
  assert.equal(friendCode("T6CFBW5"), "");
});
test("a code works only in its time and while it lasts", () => {
  assert.equal(promoRefusal(rule, 500, 0), null);
  assert.equal(promoRefusal(rule, 50, 0), "early");
  assert.equal(promoRefusal(rule, 1_000, 0), "late");
  assert.equal(promoRefusal({ ...rule, uses: 2 }, 500, 0), "empty");
  assert.equal(promoRefusal({ ...rule, enabled: false }, 500, 0), "off");
  assert.equal(promoRefusal({ ...rule, freshOnly: true }, 500, 8 * 86_400_000), "old");
});
test("the bonus is whole vubles and has a ceiling", () => {
  assert.equal(promoBonus(1_001, 20), 200);
  assert.equal(promoBonus(100, 9_999), 500);
  assert.equal(promoGift("vubli", 21), "+21 вубль");
  assert.equal(promoGift("premium", 3), "Premium на 3 дня");
});
