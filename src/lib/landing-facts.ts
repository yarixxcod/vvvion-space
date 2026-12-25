import { createServerFn } from "@tanstack/react-start";
import { currencyOf, type Currency } from "@/lib/visitor-currency";

export type LandingFacts = {
  /** null: the country is not known, the browser decides. */
  currency: Currency | null;
  /** Premium in the shop's own coins, and what those coins cost today in each currency the page can show. */
  premium: { coins: number; days: number; money: Partial<Record<Currency, number>> };
  /** Requests a day without paying and with Premium; null: no daily cap. */
  daily: { free: number | null; premium: number | null } | null;
  bot: string;
};

/** The page never waits for a slow source: what is not ready in time is simply left out. */
const soon = <T,>(work: Promise<T>, fallback: T, ms = 900) =>
  Promise.race([work.catch(() => fallback), new Promise<T>((done) => { setTimeout(() => done(fallback), ms); })]);

async function visitorCountry(): Promise<string | undefined> {
  const [{ getRequest }, { mirrorContext }, { oracleCountry }] = await Promise.all([
    import("@tanstack/react-start/server"), import("@/lib/mirror-identity.server"), import("@/lib/oracle-geoip.server"),
  ]);
  const mirror = mirrorContext.getStore();
  if (mirror) return mirror.country || undefined;
  const db = process.env.ORACLE_GEOIP_DB;
  return db ? oracleCountry(getRequest().headers, db) : undefined;
}

async function premiumMoney(coins: number): Promise<Partial<Record<Currency, number>>> {
  const [{ readVubliRate }, { minRubForVub }] = await Promise.all([import("@/lib/pay/vubli-float.server"), import("@/lib/pay/vubli-rate")]);
  const rub = minRubForVub(coins, (await readVubliRate()).perRubX1000);
  const prices: Partial<Record<Currency, number>> = { RUB: rub };
  const rates = await soon((async () => {
    const { readFxDesk } = await import("@/lib/fx/desk.server");
    return (await readFxDesk()).days.at(-1)?.rates;
  })(), undefined, 700);
  if (!rates?.RUB) return prices;
  for (const code of ["USD", "EUR", "KZT", "UZS", "KGS", "BYN", "GBP", "TRY", "AED", "GEL"] as const) {
    const perDollar = code === "USD" ? 1 : rates[code];
    if (perDollar) prices[code] = (rub / rates.RUB) * perDollar;
  }
  return prices;
}

export const getLandingFacts = createServerFn({ method: "GET" }).handler(async (): Promise<LandingFacts> => {
  const [{ priceOf }, { PREMIUM_DAYS, PREMIUM_PRICE }, { readUsagePolicy }, { PREMIUM_REQUEST_MULTIPLIER }, { readBotPublic }] = await Promise.all([
    import("@/lib/social/prices"), import("@/lib/social/premium"), import("@/lib/social/limits"), import("@/lib/social/ai-plan"), import("@/lib/social/telegram.server"),
  ]);
  const coins = await priceOf("premium", PREMIUM_PRICE).catch(() => PREMIUM_PRICE);
  const [country, prices, policy, bot] = await Promise.all([
    soon(visitorCountry(), undefined), soon(premiumMoney(coins), {}), soon(readUsagePolicy(), null), soon(readBotPublic(), { configured: false, username: "" }),
  ]);
  const free = policy?.dailyRequests ?? null;
  return {
    currency: currencyOf(country),
    premium: { coins, days: PREMIUM_DAYS, money: prices },
    daily: policy ? { free, premium: free === null ? null : free * PREMIUM_REQUEST_MULTIPLIER } : null,
    bot: /^[A-Za-z0-9_]{4,40}$/.test(bot.username) ? bot.username : "",
  };
});

export const NO_FACTS: LandingFacts = { currency: null, premium: { coins: 0, days: 30, money: {} }, daily: null, bot: "" };
