import assert from "node:assert/strict";
import test from "node:test";
import { characterCount, uiLocale } from "../src/lib/ui-format.ts";

test("formats numbers and dates using the UI language, not the browser language", () => {
  assert.equal(uiLocale("en"), "en-GB");
  assert.equal(uiLocale("kk"), "kk-KZ");
  assert.equal(uiLocale("ru"), "ru-RU");
});

test("document character labels render localized plurals", () => {
  assert.equal(characterCount(1, "en"), "1 character");
  assert.equal(characterCount(2, "en"), "2 characters");
  assert.equal(characterCount(1234, "en"), "1,234 characters");
  assert.equal(characterCount(1, "ru"), "1 символ");
  assert.equal(characterCount(22, "ru"), "22 символа");
  assert.equal(characterCount(11, "ru"), "11 символов");
  assert.equal(characterCount(7, "kk"), "7 таңба");
});

test("only known public RPC errors are translated", async () => {
  const { localizeKnownUiError } = await import("../src/lib/public-ui-error.ts");
  assert.equal(localizeKnownUiError(new Error("Участник не найден"), "en"), "Member not found");
  assert.equal(localizeKnownUiError(new Error("Участник не найден"), "ru"), "Участник не найден");
  assert.equal(localizeKnownUiError("Не больше трёх скриншотов", "kk"), "Үш скриншотқа дейін тіркеңіз");
  assert.equal(localizeKnownUiError(new Error("database details"), "en"), undefined);
  assert.equal(localizeKnownUiError("Не больше трёх скриншотов: private detail", "en"), undefined);
});
