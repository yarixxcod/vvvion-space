import test from "node:test";
import assert from "node:assert/strict";
import { formatProfileDate, uiLocale } from "../src/lib/ui-format.ts";
import { localizeAchievement } from "../src/lib/social/achievement-copy.ts";
import { localizeKnownUiError } from "../src/lib/public-ui-error.ts";

test("profile dates use the active locale and preserve UTC calendar day", () => {
  for (const lang of ["ru", "en", "kk"]) {
    assert.equal(formatProfileDate("2024-02-29", lang),
      new Intl.DateTimeFormat(uiLocale(lang), { dateStyle: "medium", timeZone: "UTC" }).format(new Date("2024-02-29T00:00:00Z")));
    assert.equal(formatProfileDate("2023-02-29", lang), "");
    assert.equal(formatProfileDate("1/1/2026", lang), "");
  }
  assert.notEqual(formatProfileDate("2024-02-29", "ru"), formatProfileDate("2024-02-29", "en"));
});

test("only known achievement codes and UI errors are localized, not arbitrary strings", () => {
  const item = { code: "hello", title: "Первое слово", text: "Написать в переписке" };
  assert.equal(localizeAchievement(item, "en").title, "First word");
  assert.equal(localizeAchievement(item, "kk").title, "Алғашқы сөз");
  assert.equal(localizeAchievement(item, "ru").title, item.title);
  assert.equal(localizeAchievement({ ...item, code: "__proto__" }, "en").title, item.title);
  assert.equal(localizeKnownUiError(new Error("Этот юзернейм уже занят"), "en"), "This username is already taken");
  assert.equal(localizeKnownUiError(new Error("unexpected diagnostic"), "en"), undefined);
});
