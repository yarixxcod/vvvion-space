import type { Chain } from "./address.ts";

export type Coin = { symbol: string; name: string; amount: number; usd: number | null; image: string | null };
export type Nft = { id: string; name: string; collection: string; image: string | null; url: string };
export type WalletReport = { coins: Coin[]; nfts: Nft[]; moreNfts: boolean; partial: boolean };
export type Prices = Record<string, { usd: number; rub: number; change: number | null }>;

const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
// eslint-disable-next-line no-control-regex -- Names come from strangers: drop control and text direction marks.
const text = (value: unknown, max = 60) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max) : "");
const picture = (value: unknown) => (typeof value === "string" && value.startsWith("https://") && value.length < 600 ? value : null);
export function units(raw: unknown, decimals: number): number {
  const digits = typeof raw === "number" && Number.isSafeInteger(raw) ? String(raw) : typeof raw === "string" ? raw : "";
  if (!/^\d{1,60}$/.test(digits) || !Number.isInteger(decimals) || decimals < 0 || decimals > 30) return 0;
  const full = digits.padStart(decimals + 1, "0");
  return Number(`${full.slice(0, full.length - decimals)}.${full.slice(full.length - decimals) || "0"}`);
}

/** Junk tokens are sent to everybody to lure people to fake sites; only known and priced ones are shown. */
export function parseJettons(body: unknown): Coin[] {
  return list(record(body).balances).flatMap((row) => {
    const jetton = record(row.jetton);
    if (jetton.verification !== "whitelist") return [];
    const amount = units(row.balance, Number(jetton.decimals));
    const price = Number(record(record(row.price).prices).USD);
    const symbol = text(jetton.symbol, 12);
    return amount > 0 && symbol ? [{ symbol, name: text(jetton.name), amount, usd: Number.isFinite(price) && price > 0 ? amount * price : null, image: picture(jetton.image) }] : [];
  }).sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0)).slice(0, 20);
}

const LURE = /[a-z0-9-]\.(com|org|net|io|me|app|xyz|site|top|gift|ton)\b|@\w|claim|airdrop|giveaway|bonus|reward|voucher/i;
export function parseTonNfts(body: unknown): Nft[] {
  return list(record(body).nft_items).flatMap((row) => {
    const address = text(row.address, 80);
    if (!/^0:[0-9a-f]{64}$/i.test(address) || row.trust === "blacklist" || row.trust === "graylist") return [];
    // An unknown collection that advertises a site or a giveaway is bait.
    if (row.trust !== "whitelist" && LURE.test(`${text(record(row.metadata).name, 200)} ${text(record(row.collection).name, 200)}`)) return [];
    const previews = list(row.previews);
    const image = picture(previews.find((item) => item.resolution === "500x500")?.url) ?? picture(previews[0]?.url);
    return [{ id: address, name: text(record(row.metadata).name) || "NFT", collection: text(record(row.collection).name), image, url: `https://tonviewer.com/${address}` }];
  });
}

export function parsePrices(body: unknown): Prices {
  const raw = record(body);
  const out: Prices = {};
  for (const [id, symbol] of Object.entries(PRICE_IDS)) {
    const row = record(raw[id]);
    if (typeof row.usd === "number" && row.usd > 0 && typeof row.rub === "number") out[symbol] = { usd: row.usd, rub: row.rub, change: typeof row.usd_24h_change === "number" ? row.usd_24h_change : null };
  }
  return out;
}
export const PRICE_IDS: Record<string, string> = { bitcoin: "BTC", ethereum: "ETH", "the-open-network": "TON", tether: "USDT", solana: "SOL" };
export const MAIN_COIN: Record<Chain, { symbol: string; name: string }> = { ton: { symbol: "TON", name: "Toncoin" }, eth: { symbol: "ETH", name: "Ether" }, btc: { symbol: "BTC", name: "Bitcoin" } };
