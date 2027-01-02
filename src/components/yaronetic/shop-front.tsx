import { Brain, ChevronRight, HardDrive, Plus, Shield, Sparkle, Wallet } from "lucide-react";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { VubleIcon } from "./vuble-coin";
import { useTx } from "@/lib/lang";
import { fmtRubApprox } from "@/lib/pay/format";

/** Every shelf has its own colour: the sign, the glow of the card and its edge are made of it. */
const HUES = { violet: "#a78bfa", green: "#5fc7a6", blue: "#86b4f2", amber: "#e2b25a", rose: "#e893ae" } as const;
type Hue = keyof typeof HUES;
const hued = (hue: Hue) => ({ "--hue": HUES[hue] }) as CSSProperties;

export function Vubles({ amount, className = "" }: { amount: number; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${className}`}>{amount.toLocaleString("ru-RU")}<VubleIcon /></span>;
}

function Sign({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" className="shop-sign grid size-11 shrink-0 place-items-center rounded-2xl">{children}</span>;
}

export function WalletCard({ balance, onTopup }: { balance: number; onTopup: () => void }) {
  const tx = useTx();
  return (
    <section className="shop-wallet flex items-center gap-2.5 rounded-3xl p-3.5 sm:gap-3 sm:p-4" aria-label={tx({ ru: "Кошелёк", en: "Wallet", kk: "Әмиян" })}>
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-bg/40 max-[369px]:hidden sm:size-12"><Wallet size={22} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[22px] leading-7 font-semibold sm:text-2xl"><Vubles amount={balance} className="gap-1.5" /></p>
        <p className="truncate text-[13px] leading-5 text-muted">{tx({ ru: "Вублей в кошельке", en: "Vubles in the wallet", kk: "Әмияндағы вубль" })}</p>
      </div>
      <button type="button" className="press inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full bg-fg px-3.5 text-[15px] font-semibold text-bg sm:px-5" onClick={onTopup}>
        <Plus size={18} aria-hidden="true" />{tx({ ru: "Пополнить", en: "Top up", kk: "Толтыру" })}
      </button>
    </section>
  );
}

/** The row goes under the edge of the screen, so that it is seen that it scrolls. */
export function ShopChips<T extends string>({ all, now, onPick }: { all: readonly (readonly [T, string])[]; now: T; onPick: (id: T) => void }) {
  const tx = useTx();
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = row.current, on = nav?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (nav && on) nav.scrollTo({ left: on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2, behavior: "smooth" });
  }, [now]);
  return (
    <nav ref={row} aria-label={tx({ ru: "Разделы магазина", en: "Shop sections", kk: "Дүкен бөлімдері" })} className="shop-chips relative -mx-4 flex gap-2 overflow-x-auto px-4 md:-mx-6 md:px-6">
      {all.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={now === id} className={`press min-h-11 shrink-0 rounded-full border px-4 text-[15px] font-medium ${now === id ? "border-transparent bg-fg text-bg" : "border-line bg-elev text-fg"}`} onClick={() => onPick(id)}>{name}</button>
      ))}
    </nav>
  );
}

export function ShelfHead({ title, more, onMore }: { title: string; more?: number | true; onMore?: () => void }) {
  const tx = useTx();
  return (
    <div className="mt-6 mb-2.5 flex min-h-8 items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {onMore ? <button type="button" className="press -my-2 inline-flex min-h-11 items-center gap-1 text-[15px] text-muted" onClick={onMore}>{tx({ ru: "Все", en: "All", kk: "Бәрі" })}{typeof more === "number" ? ` ${more}` : ""}<ChevronRight size={17} aria-hidden="true" /></button> : null}
    </div>
  );
}

/** What is already paid for speaks of its date, and what is not of its price. */
function Ware({ hue, icon, name, tag, note, until, price, term, manage, onClick }: {
  hue: Hue; icon: ReactNode; name: string; tag?: ReactNode; note: string; until?: string; price: number; term?: string; manage?: boolean; onClick: () => void;
}) {
  const tx = useTx();
  return (
    <button type="button" style={hued(hue)} data-on={until ? "" : undefined} className="press shop-ware flex min-w-0 flex-col rounded-3xl p-4 text-left max-[369px]:p-3" onClick={onClick}>
      <span className="flex w-full items-start justify-between gap-2"><Sign>{icon}</Sign>{until ? <span className="shop-on rounded-full px-2.5 max-[369px]:px-2 py-1 text-[13px] leading-4 font-semibold">{tx({ ru: "Активно", en: "Active", kk: "Белсенді" })}</span> : tag}</span>
      <span className="mt-3 text-base leading-snug font-semibold">{name}</span>
      {until ? (
        <span className="mt-0.5 text-sm leading-5 text-muted">{tx({ ru: `до ${until}`, en: `until ${until}`, kk: `${until} дейін` })}<span className="block whitespace-nowrap"><Vubles amount={price} />{term ? ` ${term}` : ""}</span></span>
      ) : (
        <>
          <span className="mt-0.5 text-sm leading-5 text-muted">{note}</span>
          <span className="mt-auto pt-2 text-base font-semibold"><Vubles amount={price} />{term ? <span className="text-sm font-normal text-muted"> {term}</span> : null}</span>
        </>
      )}
      {until && manage ? <span className="mt-auto w-full pt-3"><span className="flex items-center justify-between border-t border-line pt-3 text-[15px]">{tx({ ru: "Управлять", en: "Manage", kk: "Басқару" })}<ChevronRight size={17} className="text-muted" aria-hidden="true" /></span></span> : null}
    </button>
  );
}

export type Offer = { price: number; days: number; until: string };

export function SubsShelf({ premium, connect, onPremium, onConnect }: { premium: Offer; connect: Offer; onPremium: () => void; onConnect: () => void }) {
  const tx = useTx();
  const month = tx({ ru: "/ мес", en: "/ mo", kk: "/ ай" });
  const days = (count: number) => tx({ ru: `${count} дней`, en: `${count} days`, kk: `${count} күн` });
  return (
    <div className="grid grid-cols-2 gap-3">
      <Ware hue="violet" icon={<Sparkle size={21} />} name="Premium" tag={<Badge>{tx({ ru: "Хит", en: "Popular", kk: "Хит" })}</Badge>} note={days(premium.days)} until={premium.until} price={premium.price} term={month} manage onClick={onPremium} />
      <Ware hue="green" icon={<Shield size={21} />} name="Connect" note={days(connect.days)} until={connect.until} price={connect.price} term={month} manage onClick={onConnect} />
    </div>
  );
}

export function SpaceShelf({ mega, disk, onMega, onDisk }: { mega: Offer; disk: number; onMega: () => void; onDisk: () => void }) {
  const tx = useTx();
  return (
    <div className="grid grid-cols-2 gap-3">
      <Ware hue="blue" icon={<HardDrive size={21} />} name={tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })} note={tx({ ru: `2 ГБ на ${mega.days} дней`, en: `2 GB for ${mega.days} days`, kk: `${mega.days} күнге 2 ГБ` })} until={mega.until} price={mega.price} term={tx({ ru: "/ мес", en: "/ mo", kk: "/ ай" })} onClick={onMega} />
      <Ware hue="amber" icon={<HardDrive size={21} />} name={tx({ ru: "Доп. место", en: "More space", kk: "Қосымша орын" })} tag={<Badge>{tx({ ru: "+100 МБ", en: "+100 MB", kk: "+100 МБ" })}</Badge>} note={tx({ ru: "+100 МБ навсегда", en: "+100 MB for good", kk: "+100 МБ біржола" })} price={disk} onClick={onDisk} />
    </div>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="shop-badge rounded-full whitespace-nowrap px-2.5 max-[369px]:px-2 py-1 text-[13px] leading-4 font-semibold">{children}</span>;
}

export function BoostCard({ units, price, onClick }: { units: string[]; price: number; onClick: () => void }) {
  const tx = useTx();
  return (
    <button type="button" style={hued("rose")} data-on="" className="press shop-ware flex w-full items-start gap-3 rounded-3xl p-4 text-left" onClick={onClick}>
      <Sign><Brain size={21} /></Sign>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-[11rem] flex-1 text-base leading-snug font-semibold">{tx({ ru: "Дополнительный лимит ИИ", en: "Extra AI limit", kk: "ЖИ қосымша лимиті" })}</span>
        <span className="order-1 text-base font-semibold max-[369px]:order-3"><Vubles amount={price} /></span>
        <span className="order-2 flex w-full flex-wrap gap-1.5 max-[369px]:w-auto">{units.map((unit) => <span key={unit} className="rounded-full bg-fg/10 px-2.5 py-1 text-[13px] leading-4 text-muted">{unit}</span>)}</span>
      </span>
    </button>
  );
}

export type Look = { id: string; name: string; role: string; face: string; price: number; on: boolean };
export function LooksShelf({ looks, onPick }: { looks: Look[]; onPick: (look: Look) => void }) {
  const tx = useTx();
  return (
    <ul className="rounded-3xl border border-line bg-elev p-1.5">
      {looks.map((look) => (
        <li key={look.id} className="border-line not-first:border-t">
          <button type="button" className="press flex min-h-[4.25rem] w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left" onClick={() => onPick(look)}>
            <img src={look.face} alt="" width={46} height={46} loading="lazy" decoding="async" className="size-[46px] shrink-0 rounded-full bg-subtle object-cover" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{look.name}</span><span className="line-clamp-2 text-sm leading-5 text-muted">{look.role}</span></span>
            {look.on ? <span className="text-sm font-semibold text-ok">{tx({ ru: "Есть", en: "Yours", kk: "Бар" })}</span> : <span className="text-right font-semibold"><Vubles amount={look.price} /><span className="block text-xs font-normal text-muted">{fmtRubApprox(look.price)}</span></span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
