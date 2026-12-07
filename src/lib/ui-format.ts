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

/** Profile dates are calendar dates, not instants shown in the device time zone. */
export function formatProfileDate(iso: string, lang: Lang): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) return "";
  return new Intl.DateTimeFormat(uiLocale(lang), { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
