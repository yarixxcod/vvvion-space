/** Money on the start page follows the visitor's country, not the language of the page. */
export type Currency = "RUB" | "KZT" | "BYN" | "KGS" | "UZS" | "GEL" | "TRY" | "AED" | "GBP" | "EUR" | "USD";

const BY_COUNTRY: Record<string, Currency> = {
  RU: "RUB", KZ: "KZT", BY: "BYN", KG: "KGS", UZ: "UZS", GE: "GEL", TR: "TRY", AE: "AED", GB: "GBP",
};
for (const code of ["AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES", "ME", "MC", "AD", "SM"]) BY_COUNTRY[code] = "EUR";

/** `scale`: how a made-up rouble figure looks in this currency; `round`: the step of a sensible estimate. */
const MONEY: Record<Currency, { sign: string; before?: boolean; scale: number; round: number }> = {
  RUB: { sign: "₽", scale: 1, round: 10_000 },
  KZT: { sign: "₸", scale: 5.5, round: 50_000 },
  BYN: { sign: "Br", scale: 1 / 27, round: 500 },
  KGS: { sign: "KGS", scale: 1.1, round: 10_000 },
  UZS: { sign: "UZS", scale: 150, round: 1_000_000 },
  GEL: { sign: "₾", scale: 1 / 30, round: 500 },
  TRY: { sign: "₺", before: true, scale: 0.5, round: 5_000 },
  AED: { sign: "AED", scale: 1 / 22, round: 500 },
  GBP: { sign: "£", before: true, scale: 1 / 105, round: 100 },
  EUR: { sign: "€", scale: 1 / 92, round: 100 },
  USD: { sign: "$", before: true, scale: 1 / 80, round: 100 },
};

/** An unknown country is null: the browser's clock may know better. */
export function currencyOf(country: string | null | undefined): Currency | null {
  if (!country || !/^[A-Z]{2}$/.test(country)) return null;
  return BY_COUNTRY[country] ?? "USD";
}

const ZONES: [RegExp, Currency][] = [
  [/^Asia\/(Almaty|Astana|Aqtau|Aqtobe|Atyrau|Oral|Qostanay|Qyzylorda)$/, "KZT"],
  [/^(Europe\/(Moscow|Kaliningrad|Samara|Volgograd|Saratov|Astrakhan|Ulyanovsk|Kirov)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Novokuznetsk|Barnaul|Tomsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Khandyga|Vladivostok|Ust-Nera|Sakhalin|Magadan|Srednekolymsk|Kamchatka|Anadyr))$/, "RUB"],
  [/^Europe\/Minsk$/, "BYN"], [/^Asia\/Bishkek$/, "KGS"], [/^Asia\/(Tashkent|Samarkand)$/, "UZS"], [/^Asia\/Tbilisi$/, "GEL"],
  [/^(Europe|Asia)\/Istanbul$/, "TRY"], [/^Asia\/Dubai$/, "AED"], [/^Europe\/London$/, "GBP"],
  [/^Europe\/(Berlin|Paris|Madrid|Rome|Amsterdam|Brussels|Vienna|Lisbon|Dublin|Helsinki|Tallinn|Riga|Vilnius|Athens|Bratislava|Ljubljana|Zagreb|Luxembourg|Malta|Monaco|Podgorica)$/, "EUR"],
];

export function currencyOfZone(zone: string | undefined): Currency | null {
  return zone ? ZONES.find(([pattern]) => pattern.test(zone))?.[1] ?? null : null;
}

export const currencyOfLang = (lang: string): Currency => (lang === "kk" ? "KZT" : lang === "en" ? "USD" : "RUB");

/** Spaces by hand: number formatting of the server and the browser can differ. */
export function money(value: number, currency: Currency): string {
  const { sign, before } = MONEY[currency];
  const cents = value < 100 && !Number.isInteger(value);
  const [whole, part] = (cents ? value.toFixed(2) : String(Math.round(value))).split(".");
  const digits = whole!.replace(/\B(?=(\d{3})+$)/g, before ? "," : "\u00a0") + (part ? `${before ? "." : ","}${part}` : "");
  return before ? `${sign}${digits}` : `${digits}\u00a0${sign}`;
}

/** A made-up amount in roubles, restated so that it looks like a real estimate in the visitor's money. */
export function sample(rub: number, currency: Currency): number {
  const { scale, round } = MONEY[currency];
  return Math.round((rub * scale) / round) * round;
}

/** A real price: two meaningful digits are enough next to "about". */
export function about(value: number): number {
  if (value < 10) return Math.round(value * 10) / 10;
  const step = value < 100 ? 1 : 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step;
}
