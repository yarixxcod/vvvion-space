const locales = { ru: "ru-RU", en: "en-GB", kk: "kk-KZ" } as const;

/** Admin timestamps use the same locale, date order and local timezone indication. */
export function adminDate(value: string, lang: keyof typeof locales = "ru", zone = false): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locales[lang], {
    year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit",
    ...(zone ? { timeZoneName: "short" } : {}),
  }).format(date);
}
