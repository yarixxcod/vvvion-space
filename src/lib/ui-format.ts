import type { Lang } from "./i18n.ts";

const locales = { ru: "ru-RU", en: "en-GB", kk: "kk-KZ" } as const;

export function uiLocale(lang: Lang): (typeof locales)[Lang] {
  return locales[lang];
}

export function characterCount(count: number, lang: Lang): string {
  const n = count.toLocaleString(uiLocale(lang));
  if (lang === "kk") return `${n} таңба`;
  const form = new Intl.PluralRules(uiLocale(lang)).select(count);
  if (lang === "en") return `${n} ${form === "one" ? "character" : "characters"}`;
  return `${n} ${form === "one" ? "символ" : form === "few" ? "символа" : "символов"}`;
}
