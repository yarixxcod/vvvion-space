import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Gem, Plus, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { explorerUrl, looksSecret, readAddress, shortAddress, type Chain } from "@/lib/crypto/address";
import type { Coin, Nft, Prices } from "@/lib/crypto/parse";
import { getCryptoDesk, unwatchWallet, watchWallet, type CryptoDesk as Desk, type WatchedWallet } from "@/lib/crypto/wallets.fn";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";
import "./crypto-desk.css";

const CHAIN_NAME: Record<Chain, string> = { ton: "TON", eth: "Ethereum", btc: "Bitcoin" };
const usdOf = (coin: Coin, prices: Prices) => coin.usd ?? (prices[coin.symbol] ? coin.amount * prices[coin.symbol]!.usd : null);

export function CryptoDesk({ onTopup }: { onTopup: () => void }) {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [desk, setDesk] = useState<Desk | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const tries = useRef(0);
  const load = useCallback(() => getCryptoDesk().then((next) => { setDesk(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { void load(); }, [load]);
  // Fresh balances arrive a little later: ask again a few times, then leave it.
  const waiting = Boolean(desk?.wallets.some((wallet) => wallet.stale));
  useEffect(() => {
    if (!waiting) { tries.current = 0; return; }
    if (tries.current >= 6) return;
    const timer = setTimeout(() => { tries.current++; void load(); }, 4_000);
    return () => clearTimeout(timer);
  }, [desk, waiting, load]);

  const usd = (value: number) => value.toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: value >= 1000 ? 0 : 2 });
  const secret = looksSecret(address);
  const found = secret ? null : readAddress(address);
  const total = desk ? desk.wallets.flatMap((wallet) => wallet.report?.coins ?? []).reduce((sum, coin) => sum + (usdOf(coin, desk.prices) ?? 0), 0) : 0;
  const rub = desk?.prices.USDT ? total * (desk.prices.USDT.rub / desk.prices.USDT.usd) : null;
  const nfts = desk?.wallets.flatMap((wallet) => wallet.report?.nfts ?? []) ?? [];

  async function act(work: () => Promise<Desk>, done?: () => void) {
    setBusy(true);
    try { setDesk(await work()); tries.current = 0; done?.(); }
    catch (error) { toast.error(error instanceof Error ? error.message : tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" })); }
    finally { setBusy(false); }
  }

  return (
    <section className="vv-bank-panel min-w-0 space-y-4" aria-label={tx({ ru: "Криптовалюта и NFT", en: "Crypto and NFT", kk: "Криптовалюта және NFT" })}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Wallet className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm text-muted">{tx({ ru: "Криптовалюта и NFT", en: "Crypto and NFT", kk: "Криптовалюта және NFT" })}</h3>
          <p className="font-serif text-2xl leading-tight tabular-nums">{desk?.wallets.length ? usd(total) : tx({ ru: "Кошельки в одном месте", en: "Your wallets together", kk: "Әмияндар бір жерде" })}</p>
          {desk?.wallets.length && rub !== null ? <p className="text-xs text-muted tabular-nums">≈ {rub.toLocaleString(locale, { maximumFractionDigits: 0 })} ₽</p> : null}
        </div>
        <button type="button" className="press min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm font-medium" onClick={onTopup}>{tx({ ru: "Купить вубли", en: "Buy Vubli", kk: "Вубль алу" })}</button>
      </div>

      {desk && Object.keys(desk.prices).length ? <ul className="cd-prices" aria-label={tx({ ru: "Курсы", en: "Prices", kk: "Бағамдар" })}>{Object.entries(desk.prices).map(([symbol, price]) => <li key={symbol}>
        <span className="text-xs text-muted">{symbol}</span><b className="tabular-nums">{usd(price.usd)}</b>
        {price.change === null ? null : <span className={cn("text-xs font-semibold tabular-nums", Math.abs(price.change) < 0.05 ? "text-muted" : price.change > 0 ? "text-ok" : "text-danger")}>{price.change > 0 ? "+" : ""}{price.change.toLocaleString(locale, { maximumFractionDigits: 1 })}%</span>}
      </li>)}</ul> : null}

      {!desk ? (failed ? <p className="text-sm text-muted">{tx({ ru: "Раздел сейчас не открылся.", en: "This section did not open.", kk: "Бөлім ашылмады." })} <button type="button" className="press min-h-11 underline" onClick={() => void load()}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></p> : <p className="flex items-center gap-2 text-sm text-muted"><Spinner />{tx({ ru: "Открываем…", en: "Opening…", kk: "Ашылуда…" })}</p>) : <>
        {desk.wallets.map((wallet) => <WalletCard key={wallet.id} wallet={wallet} prices={desk.prices} usd={usd} locale={locale} busy={busy} onDrop={() => {
          if (window.confirm(tx({ ru: "Убрать адрес из кошелька VVVion? С самим кошельком ничего не случится.", en: "Remove this address? Nothing happens to the wallet itself.", kk: "Мекенжайды алып тастау керек пе? Әмиянның өзіне ештеңе болмайды." }))) void act(() => unwatchWallet({ data: wallet.id }));
        }} />)}
        {nfts.length ? <NftGrid nfts={nfts} more={desk.wallets.some((wallet) => wallet.report?.moreNfts)} /> : null}
        {adding ? (
          <form className="space-y-2 rounded-2xl bg-subtle p-3" onSubmit={(event) => { event.preventDefault(); if (found && !busy) void act(() => watchWallet({ data: { address: found.address, label } }), () => { setAdding(false); setAddress(""); setLabel(""); }); }}>
            <label className="block text-xs text-muted">{tx({ ru: "Публичный адрес кошелька", en: "Public wallet address", kk: "Әмиянның ашық мекенжайы" })}
              <input className="field mt-1" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={address} placeholder="UQ… / 0x… / bc1…" aria-invalid={secret || undefined} onChange={(event) => setAddress(event.target.value)} /></label>
            {secret ? <p role="alert" className="text-sm text-danger">{tx({ ru: "Это секретная фраза или ключ. Никому их не вводите, даже здесь: нужен только адрес. Мы это не отправили.", en: "This is a secret phrase or key. Never enter it anywhere, not even here: only the address is needed. We did not send it.", kk: "Бұл құпия сөз тіркесі не кілт. Оны ешқайда, тіпті мұнда да енгізбеңіз: тек мекенжай керек. Біз оны жіберген жоқпыз." })}</p>
              : address && !found ? <p className="text-xs text-muted">{tx({ ru: "Подходят адреса TON, Ethereum и Bitcoin.", en: "TON, Ethereum and Bitcoin addresses work.", kk: "TON, Ethereum және Bitcoin мекенжайлары жарайды." })}</p>
              : found ? <p className="text-xs text-muted">{tx({ ru: "Сеть", en: "Network", kk: "Желі" })}: <b className="text-fg">{CHAIN_NAME[found.chain]}</b></p> : null}
            <input className="field" maxLength={30} value={label} placeholder={tx({ ru: "Название, если нужно", en: "Name, optional", kk: "Атауы, қаласаңыз" })} aria-label={tx({ ru: "Название", en: "Name", kk: "Атауы" })} onChange={(event) => setLabel(event.target.value)} />
            <div className="flex gap-2"><button type="submit" disabled={!found || busy} className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-40">{busy ? <Spinner /> : null}{tx({ ru: "Добавить", en: "Add", kk: "Қосу" })}</button>
              <button type="button" className="press min-h-11 px-3 text-sm text-muted" onClick={() => { setAdding(false); setAddress(""); }}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button></div>
          </form>
        ) : desk.wallets.length < desk.max ? <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />{tx({ ru: "Добавить кошелёк", en: "Add a wallet", kk: "Әмиян қосу" })}</button> : null}
      </>}
      <p className="flex gap-2 text-xs leading-relaxed text-muted"><ShieldCheck className="size-4 shrink-0 text-ok" aria-hidden />{tx({
        ru: "VVVion только показывает баланс по публичному адресу. Перевести ваши монеты он не может, секретную фразу никогда не просит. Адреса видите только вы. Цены: CoinGecko.",
        en: "VVVion only shows the balance of a public address. It cannot move your coins and never asks for a secret phrase. Only you see the addresses. Prices: CoinGecko.",
        kk: "VVVion ашық мекенжай бойынша балансты ғана көрсетеді. Монеталарыңызды аудара алмайды, құпия сөз тіркесін ешқашан сұрамайды. Мекенжайды тек сіз көресіз. Бағалар: CoinGecko.",
      })}</p>
    </section>
  );
}

function WalletCard({ wallet, prices, usd, locale, busy, onDrop }: { wallet: WatchedWallet; prices: Prices; usd: (value: number) => string; locale: string; busy: boolean; onDrop: () => void }) {
  const tx = useTx();
  const name = wallet.label || CHAIN_NAME[wallet.chain];
  return (
    <article className="rounded-2xl border border-line p-3" aria-label={name}>
      <div className="flex items-center gap-2">
        <span className="cd-chain" data-chain={wallet.chain}>{CHAIN_NAME[wallet.chain].slice(0, 1)}</span>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{name}</p><a className="inline-flex items-center gap-1 font-mono text-xs text-muted" href={explorerUrl(wallet.chain, wallet.address)} target="_blank" rel="noreferrer">{shortAddress(wallet.address)}<ExternalLink className="size-3" aria-hidden /></a></div>
        {wallet.stale ? <Spinner className="size-4 text-muted" /> : null}
        <button type="button" disabled={busy} className="press grid size-11 place-items-center rounded-xl text-muted" aria-label={`${tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}: ${name}`} onClick={onDrop}><Trash2 className="size-4" aria-hidden /></button>
      </div>
      {wallet.report ? <ul className="mt-2">{wallet.report.coins.map((coin, i) => {
        const value = usdOf(coin, prices);
        return <li key={i} className="flex min-h-10 items-center gap-2 border-t border-line text-sm">
          {coin.image ? <img src={coin.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-6 rounded-full" /> : null}
          <span className="min-w-0 flex-1 truncate">{coin.name}</span>
          <span className="text-right tabular-nums"><b>{coin.amount.toLocaleString(locale, { maximumFractionDigits: coin.amount >= 1 ? 4 : 8 })} {coin.symbol}</b>{value === null ? null : <span className="block text-xs text-muted">{usd(value)}</span>}</span>
        </li>;
      })}</ul> : <p className="mt-2 text-sm text-muted">{tx({ ru: "Читаем баланс, это до 20 секунд.", en: "Reading the balance, up to 20 seconds.", kk: "Баланс оқылуда, 20 секундқа дейін." })}</p>}
      {wallet.report?.partial ? <p className="mt-1 text-xs text-muted">{tx({ ru: "Часть токенов сейчас не прочиталась.", en: "Some tokens could not be read right now.", kk: "Кейбір токендер қазір оқылмады." })}</p> : null}
    </article>
  );
}

function NftGrid({ nfts, more }: { nfts: Nft[]; more: boolean }) {
  const tx = useTx();
  const [all, setAll] = useState(false);
  const shown = all ? nfts : nfts.slice(0, 6);
  return <div>
    <h4 className="flex items-center gap-2 text-sm font-semibold"><Gem className="size-4 text-accent" aria-hidden />NFT · {nfts.length}{more ? "+" : ""}</h4>
    <ul className="cd-nfts mt-2">{shown.map((nft) => <li key={nft.id}><a className="press block" href={nft.url} target="_blank" rel="noreferrer">
      <span className="cd-art">{nft.image ? <img src={nft.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <Gem className="size-6" aria-hidden />}</span>
      <span className="mt-1 block truncate text-xs font-semibold">{nft.name}</span><span className="block truncate text-xs text-muted">{nft.collection || "TON"}</span></a></li>)}</ul>
    {nfts.length > 6 ? <button type="button" className="press mt-2 min-h-11 text-sm text-accent" onClick={() => setAll(!all)}>{all ? tx({ ru: "Свернуть", en: "Show less", kk: "Жию" }) : tx({ ru: "Показать все", en: "Show all", kk: "Бәрін көрсету" })}</button> : null}
  </div>;
}
