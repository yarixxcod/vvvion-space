import countries from "./countries.json" with { type: "json" };
import { uiLocale } from "../ui-format.ts";
import type { Lang } from "../i18n.ts";

/** Accounts keep the Russian name of a country; people see the one of their language. */
export function countryName(kept: string | null | undefined, lang: Lang): string {
  if (!kept || lang === "ru") return kept || "";
  const iso = countries.find((row) => row.name === kept)?.iso;
  if (!iso) return kept;
  try {
    return new Intl.DisplayNames([uiLocale(lang)], { type: "region" }).of(iso) || kept;
  } catch {
    return kept;
  }
}

/** Every country in the order of the chosen language: what is kept, what is seen. */
export function countryList(lang: Lang): { iso: string; kept: string; shown: string }[] {
  const order = new Intl.Collator(uiLocale(lang));
  return countries.map((row) => ({ iso: row.iso, kept: row.name, shown: countryName(row.name, lang) })).sort((a, b) => order.compare(a.shown, b.shown));
}
