import type { Lang } from "./i18n.ts";

const locales = { ru: "ru-RU", en: "en-GB", kk: "kk-KZ" } as const;

let kazakh: boolean | null = null;
/** Many phones have no Kazakh names of months and write "2027 M01 1". The Russian ones are better than that. */
const knowsKazakh = () => kazakh ??= !/M0?1/.test(new Intl.DateTimeFormat("kk-KZ", { month: "long", timeZone: "UTC" }).format(0));
export function uiLocale(lang: Lang): (typeof locales)[Lang] {
  return lang === "kk" && !knowsKazakh() ? locales.ru : locales[lang];
}

export function characterCount(count: number, lang: Lang): string {
  const n = count.toLocaleString(uiLocale(lang));
  if (lang === "kk") return `${n} таңба`;
  const form = new Intl.PluralRules(uiLocale(lang)).select(count);
  if (lang === "en") return `${n} ${form === "one" ? "character" : "characters"}`;
  return `${n} ${form === "one" ? "символ" : form === "few" ? "символа" : "символов"}`;
}

/** "4 очка лиги": the number with its word in the right form. */
export function leaguePoints(count: number, lang: Lang): string {
  if (lang === "kk") return `${count} лига ұпайы`;
  const form = new Intl.PluralRules(uiLocale(lang)).select(count);
  if (lang === "en") return `${count} league ${form === "one" ? "point" : "points"}`;
  return `${count} ${form === "one" ? "очко" : form === "few" ? "очка" : "очков"} лиги`;
}

/** Profile dates are calendar dates, not instants shown in the device time zone. */
export function formatProfileDate(iso: string, lang: Lang, style: "medium" | "long" = "medium"): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(iso + "T00:00:00Z");
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) return "";
  return new Intl.DateTimeFormat(uiLocale(lang), { dateStyle: style, timeZone: "UTC" }).format(date);
}
