import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { WALLET_MAX, type Chain } from "./address";
import { MAIN_COIN, parseJettons, parsePrices, parseTonNfts, PRICE_IDS, units, type Coin, type Prices, type WalletReport } from "./parse";

const FRESH_MS = 5 * 60_000;
export type WatchedWallet = { id: string; chain: Chain; address: string; label: string; report: WalletReport | null; readAt: number | null; stale: boolean };
export type CryptoDesk = { wallets: WatchedWallet[]; prices: Prices; max: number };

async function get(url: string, init: RequestInit = {}): Promise<unknown> {
  if (process.env.VV_NO_OUTBOUND === "1") throw new Error("offline");
  const response = await fetch(url, { ...init, headers: { accept: "application/json", "user-agent": "vvvion.space", ...init.headers }, signal: AbortSignal.timeout(9_000) });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`status ${response.status}`); }
  const text = await response.text();
  if (text.length > 3_000_000) throw new Error("too large");
  return JSON.parse(text);
}

/** TonAPI answers one request in four seconds without a key, so the whole site shares one line. */
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
function tonapi(path: string): Promise<unknown> {
  const key = process.env.TONAPI_KEY?.trim();
  if (key) return get(`https://tonapi.io/v2/${path}`, { headers: { authorization: `Bearer ${key}` } });
  if (waiting >= 24) return Promise.reject(new Error("busy"));
  waiting++;
  const job = line.then(() => get(`https://tonapi.io/v2/${path}`));
  line = job.catch(() => undefined).then(() => new Promise((resolve) => setTimeout(resolve, 4_200)));
  return job.finally(() => { waiting--; });
}

/** Main ERC-20 dollars; the rest of Ethereum tokens is mostly junk mail. */
const ERC20 = [
  { symbol: "USDT", name: "Tether USD", contract: "0xdac17f958d2ee523a2206206994597c13d831ec7", decimals: 6 },
  { symbol: "USDC", name: "USD Coin", contract: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", decimals: 6 },
];
const fromHex = (value: unknown) => (typeof value === "string" && /^0x[0-9a-f]{1,64}$/i.test(value) ? BigInt(value).toString() : null);

async function readChain(chain: Chain, address: string): Promise<WalletReport> {
  const main = (amount: number): Coin => ({ ...MAIN_COIN[chain], amount, usd: null, image: null });
  if (chain === "btc") {
    const body = (await get(`https://mempool.space/api/address/${address}`)) as { chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number } };
    const { funded_txo_sum: got, spent_txo_sum: spent } = body.chain_stats ?? {};
    if (typeof got !== "number" || typeof spent !== "number") throw new Error("shape");
    return { coins: [main(units(got - spent, 8))], nfts: [], moreNfts: false, partial: false };
  }
  if (chain === "eth") {
    const calls = [
      { jsonrpc: "2.0", id: 0, method: "eth_getBalance", params: [address, "latest"] },
      ...ERC20.map((token, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ to: token.contract, data: `0x70a08231${address.slice(2).padStart(64, "0")}` }, "latest"] })),
    ];
    const answers = await Promise.all(calls.map(async (call) => fromHex(((await get("https://ethereum-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(call) })) as { result?: unknown }).result)));
    if (answers[0] === null) throw new Error("shape");
    const tokens = ERC20.flatMap((token, i) => { const amount = units(answers[i + 1], token.decimals); return amount > 0 ? [{ symbol: token.symbol, name: token.name, amount, usd: amount, image: null }] : []; });
    return { coins: [main(units(answers[0], 18)), ...tokens], nfts: [], moreNfts: false, partial: answers.includes(null) };
  }
  const at = `accounts/${encodeURIComponent(address)}`;
  const account = (await tonapi(at)) as { balance?: unknown };
  // Tokens and collectibles are extras: without them the balance is still worth showing.
  const [jettons, nfts] = await Promise.all([tonapi(`${at}/jettons?currencies=usd`).catch(() => null), tonapi(`${at}/nfts?limit=60&indirect_ownership=true`).catch(() => null)]);
  const all = parseTonNfts(nfts);
  return { coins: [main(units(typeof account.balance === "number" ? String(account.balance) : account.balance, 9)), ...parseJettons(jettons)], nfts: all.slice(0, 48), moreNfts: all.length > 48, partial: !jettons || !nfts };
}

let priced: { until: number; prices: Prices } = { until: 0, prices: {} };
let pricing: Promise<void> | undefined;
export async function readPrices(): Promise<Prices> {
  if (priced.until < Date.now()) {
    pricing ??= get(`https://api.coingecko.com/api/v3/simple/price?ids=${Object.keys(PRICE_IDS).join(",")}&vs_currencies=usd,rub&include_24hr_change=true`)
      .then((body) => { const prices = parsePrices(body); priced = { until: Date.now() + 3 * 60_000, prices: Object.keys(prices).length ? prices : priced.prices }; })
      .catch(() => { priced = { until: Date.now() + 60_000, prices: priced.prices }; }).finally(() => { pricing = undefined; });
    await pricing;
  }
  return priced.prices;
}

type Row = { id: string; chain: Chain; address: string; label: string; report: WalletReport | null; at: number | null };
const reading = new Map<string, Promise<void>>();

function refresh(row: Row): Promise<void> {
  const job = reading.get(row.id) ?? readChain(row.chain, row.address).then(async (report) => {
    await (await getSql())`update crypto_wallets set report = ${JSON.stringify(report)}::jsonb, read_at = now() where id = ${row.id}`;
  }).finally(() => reading.delete(row.id));
  reading.set(row.id, job);
  return job;
}

/** Shows what is known at once; old balances are read again behind the scenes and the page asks once more. */
export async function readDesk(userId: string): Promise<CryptoDesk> {
  const sql = await getSql();
  const rows = await sql<Row>`select id, chain, address, label, report, (extract(epoch from read_at) * 1000)::float8 as at from crypto_wallets where user_id = ${userId} order by created_at`;
  const prices = await readPrices();
  return {
    max: WALLET_MAX, prices,
    wallets: rows.map((row) => {
      const readAt = row.at === null ? null : Number(row.at);
      const stale = !readAt || readAt < Date.now() - FRESH_MS;
      if (stale) void refresh(row).catch(() => undefined);
      return { id: row.id, chain: row.chain, address: row.address, label: row.label, report: row.report, readAt, stale };
    }),
  };
}

export async function addWallet(userId: string, wallet: { chain: Chain; address: string; label: string }): Promise<CryptoDesk> {
  const sql = await getSql();
  const added = await sql<{ id: string }>`
    insert into crypto_wallets (id, user_id, chain, address, label)
    select ${randomUUID()}, ${userId}, ${wallet.chain}, ${wallet.address}, ${wallet.label}
    where (select count(*) from crypto_wallets where user_id = ${userId}) < ${WALLET_MAX}
    on conflict (user_id, chain, address) do update set label = excluded.label returning id`;
  if (!added.length) throw new Error(`Можно добавить до ${WALLET_MAX} адресов`);
  return readDesk(userId);
}

export async function dropWallet(userId: string, id: string): Promise<CryptoDesk> {
  await (await getSql())`delete from crypto_wallets where id = ${id} and user_id = ${userId}`;
  return readDesk(userId);
}
