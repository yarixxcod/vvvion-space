/** The rules of promo codes. Pure: the pages, the server and the tests share them. */
export type PromoKind = "bonus" | "vubli" | "premium" | "connect";
export type PromoRule = {
  kind: PromoKind; amount: number; enabled: boolean; startsAt: number; endsAt: number | null;
  maxUses: number | null; uses: number; freshOnly: boolean;
};
export type PromoRefusal = "off" | "early" | "late" | "empty" | "old";

/** Case and look-alike dashes do not matter to the one who types it. */
export function promoCode(value: unknown): string {
  if (typeof value !== "string") return "";
  const code = value.normalize("NFKC").trim().toUpperCase().replace(/[–—−]/g, "-").replace(/\s+/g, "");
  return /^[A-ZА-ЯЁ0-9_-]{3,24}$/.test(code) ? code : "";
}
/** The code of a friend looks different: eight small letters and digits. */
export function friendCode(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/^.*\/r\//, "").toLowerCase();
  return /^[a-z0-9]{8}$/.test(text) ? text : "";
}

export function promoRefusal(rule: PromoRule, now: number, accountAge: number): PromoRefusal | null {
  if (!rule.enabled) return "off";
  if (now < rule.startsAt) return "early";
  if (rule.endsAt !== null && now >= rule.endsAt) return "late";
  if (rule.maxUses !== null && rule.uses >= rule.maxUses) return "empty";
  if (rule.freshOnly && accountAge > 7 * 86_400_000) return "old";
  return null;
}
export const REFUSED: Record<PromoRefusal, string> = {
  off: "Этот промокод больше не действует",
  early: "Этот промокод ещё не начал действовать",
  late: "Срок промокода закончился",
  empty: "Этот промокод уже разобрали",
  old: "Этот промокод только для новых аккаунтов",
};

/** What a per cent adds to one top-up. */
export const promoBonus = (total: number, percent: number) => Math.max(0, Math.floor((total * Math.min(percent, 500)) / 100));

export const PROMO_LIMIT: Record<PromoKind, number> = { bonus: 500, vubli: 100_000, premium: 366, connect: 366 };

function noun(n: number, one: string, few: string, many: string) {
  const tail = Math.abs(n) % 100;
  if (tail > 10 && tail < 20) return many;
  return tail % 10 === 1 ? one : tail % 10 > 1 && tail % 10 < 5 ? few : many;
}
export function promoGift(kind: PromoKind, amount: number): string {
  if (kind === "bonus") return `+${amount} % к следующему пополнению`;
  if (kind === "vubli") return `+${amount} ${noun(amount, "вубль", "вубля", "вублей")}`;
  return `${kind === "premium" ? "Premium" : "Connect"} на ${amount} ${noun(amount, "день", "дня", "дней")}`;
}
