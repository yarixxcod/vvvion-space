import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { VubleIcon } from "./vuble-coin";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { fmtRubApprox, fmtVub } from "@/lib/pay/format";
import { openPet } from "@/lib/pet/open";
import { getPet } from "@/lib/pet/pet";
import { discountOf, foodCost, foodOf, MOST_AT_ONCE, type FoodId } from "@/lib/pet/pet-core";
import type { PetState } from "@/lib/pet/pet.server";
import { isFaceVariant } from "./model-face";
import { MyFace } from "./worn-look";
import { ShelfHead, Vubles } from "./shop-front";

export type FoodRow = PetState["foods"][number];

export function FoodArt({ id, className = "" }: { id: string; className?: string }) {
  return <img src={`/food/${id}.webp`} alt="" width={256} height={256} loading="lazy" decoding="async" draggable={false} className={`select-none object-contain ${className}`} />;
}

/** One kind of food: how many, what it costs, and the purchase itself. */
export function FoodBuy({ food, favorite, balance, onClose, onBought, onTopup }: {
  food: FoodRow; favorite: boolean; balance: number; onClose: () => void; onBought: (id: FoodId, count: number) => void; onTopup: (short: number) => void;
}) {
  const tx = useTx();
  const [count, setCount] = useState(10), [busy, setBusy] = useState(false);
  const order = useRef<{ key: string; count: number } | null>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = pushBackLayer(() => close.current());
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopImmediatePropagation(); close.current(); } };
    window.addEventListener("keydown", key, true);
    return () => { back(); window.removeEventListener("keydown", key, true); };
  }, []);
  const about = foodOf(food.id), price = food.price ?? 0, total = foodCost(price, count), short = Math.max(0, total - balance), title = about ? tx(about.title) : food.id;
  const set = (next: number) => setCount(Math.max(1, Math.min(MOST_AT_ONCE, Math.round(next) || 1)));
  async function buy() {
    if (busy) return;
    // The same purchase asked again after a lost answer is not paid twice.
    if (order.current?.count !== count) order.current = { key: crypto.randomUUID(), count };
    setBusy(true);
    try {
      const res = await fetch("/api/shop/purchase", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sku: `food:${food.id}`, count, idempotencyKey: order.current.key }) });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) { order.current = null; throw new Error(body.message || tx({ ru: "Покупка не прошла", en: "Purchase failed", kk: "Сатып алу сәтсіз аяқталды" })); }
      window.dispatchEvent(new Event("vv-wallet-refresh"));
      haptic("success");
      onBought(food.id, count);
    } catch (err) {
      haptic("error");
      toast.error(err instanceof Error ? err.message : tx({ ru: "Покупка не прошла", en: "Purchase failed", kk: "Сатып алу сәтсіз аяқталды" }));
    } finally { setBusy(false); }
  }
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[230] flex items-end sm:items-center sm:justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="vv-sheet w-full px-5 pt-5 sm:max-w-md" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-4">
          <FoodArt id={food.id} className="size-24 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xl font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted">{tx({ ru: `Радость +${food.joy} за штуку`, en: `+${food.joy} joy each`, kk: `Бір данасы +${food.joy} қуаныш` })}{favorite ? tx({ ru: ", любимое угощение", en: ", the favourite treat", kk: ", сүйікті тағамы" }) : ""}</p>
            <p className="mt-0.5 text-sm text-muted">{tx({ ru: `В запасе: ${food.count}`, en: `In stock: ${food.count}`, kk: `Қорда: ${food.count}` })}</p>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <button type="button" className="press grid size-12 shrink-0 place-items-center rounded-full bg-subtle disabled:opacity-40" disabled={count <= 1} aria-label={tx({ ru: "Меньше", en: "Less", kk: "Азырақ" })} onClick={() => set(count - 1)}><Minus size={20} /></button>
          <input type="range" min={1} max={MOST_AT_ONCE} value={count} onChange={(event) => set(Number(event.target.value))} className="min-w-0 flex-1 accent-[var(--accent)]" aria-label={tx({ ru: "Сколько штук", en: "How many", kk: "Неше дана" })} />
          <button type="button" className="press grid size-12 shrink-0 place-items-center rounded-full bg-subtle disabled:opacity-40" disabled={count >= MOST_AT_ONCE} aria-label={tx({ ru: "Больше", en: "More", kk: "Көбірек" })} onClick={() => set(count + 1)}><Plus size={20} /></button>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {[1, 10, 50, 100].map((some) => (
            <button key={some} type="button" aria-pressed={count === some} className={`press flex min-h-14 flex-col items-center justify-center rounded-2xl text-sm font-medium ${count === some ? "bg-accent text-accent-fg" : "bg-subtle"}`} onClick={() => set(some)}>
              <span className="tabular-nums">{some}</span>{discountOf(some) ? <span className="text-xs opacity-75">−{discountOf(some)}%</span> : null}
            </button>
          ))}
        </div>
        <div className="mt-5 flex items-end justify-between gap-3" aria-live="polite">
          <div><p className="text-sm text-muted">{tx({ ru: `${count} шт.`, en: `${count} pcs`, kk: `${count} дана` })}</p><p className="flex items-center gap-2 text-2xl font-semibold tabular-nums"><VubleIcon />{fmtVub(total)}</p></div>
          <p className="text-right text-sm text-muted">{fmtRubApprox(total)}<br />{tx({ ru: "В кошельке", en: "In the wallet", kk: "Әмиянда" })} {fmtVub(balance)}</p>
        </div>
        <button type="button" disabled={busy} className="press mt-4 min-h-12 w-full rounded-2xl bg-accent font-semibold text-accent-fg disabled:opacity-50" onClick={() => (short ? onTopup(short) : void buy())}>
          {short ? tx({ ru: "Пополнить кошелёк", en: "Top up the wallet", kk: "Әмиянды толтыру" }) : busy ? tx({ ru: "Покупаю…", en: "Buying…", kk: "Сатып алынуда…" }) : tx({ ru: "Купить", en: "Buy", kk: "Сатып алу" })}
        </button>
      </div>
    </div>, document.body);
}

/** The shelf in the shop. The banner leads to the one all this is for. */
export function FoodShelf({ balance, onTopup, brief, onMore }: { balance: number; onTopup: (short: number) => void; brief: boolean; onMore: () => void }) {
  const tx = useTx();
  const [pet, setPet] = useState<PetState | null>(null), [pick, setPick] = useState<FoodId | null>(null);
  const load = () => { void getPet().then(setPet).catch(() => undefined); };
  useEffect(() => { load(); window.addEventListener("vv-wallet-refresh", load); return () => window.removeEventListener("vv-wallet-refresh", load); }, []);
  if (!pet) return null;
  const foods = pet.foods.filter((food) => food.price !== null), chosen = foods.find((food) => food.id === pick);
  const cards = (
    <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
      {(brief ? foods.slice(0, 6) : foods).map((food, at) => (
        <li key={food.id} className={brief && at > 2 ? `hidden ${at === 3 ? "sm:block" : "md:block"}` : ""}>
          <button type="button" className="press relative flex h-full w-full flex-col items-center rounded-3xl border border-line bg-elev px-2 pt-3 pb-3.5 text-center" onClick={() => setPick(food.id)}>
            <FoodArt id={food.id} className="aspect-square h-auto w-full max-w-24" />
            <span className="mt-1.5 w-full truncate text-sm font-medium">{tx(foodOf(food.id)!.title)}</span>
            <Vubles amount={food.price ?? 0} className="mt-0.5 font-semibold" />
            {food.count ? <span className="absolute top-2 right-2 rounded-full border border-line bg-subtle px-2 py-0.5 text-xs font-semibold tabular-nums" aria-label={tx({ ru: `В запасе ${food.count}`, en: `${food.count} in stock`, kk: `Қорда ${food.count}` })}>×{food.count}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
  const sheet = chosen ? <FoodBuy food={chosen} favorite={pet.favorite === chosen.id} balance={balance} onClose={() => setPick(null)} onTopup={(short) => { setPick(null); onTopup(short); }} onBought={(_, count) => {
        setPick(null); load();
        toast.success(tx({ ru: `Куплено: ${tx(foodOf(chosen.id)!.title)}, ${count} шт.`, en: `Bought: ${tx(foodOf(chosen.id)!.title)}, ${count}`, kk: `Сатып алынды: ${tx(foodOf(chosen.id)!.title)}, ${count} дана` }), { action: { label: tx({ ru: "Покормить", en: "Feed", kk: "Тамақтандыру" }), onClick: openPet } });
      }} /> : null;
  if (brief) return <><ShelfHead title={tx({ ru: "Еда для виона", en: "Food for the vion", kk: "Вионға тағам" })} more={foods.length} onMore={onMore} />{cards}{sheet}</>;
  return (
    <section className="mt-4 grid gap-3">
      <button type="button" className="press flex w-full items-center gap-4 rounded-3xl border border-line bg-elev px-4 py-4 text-left" onClick={openPet}>
        <MyFace variant={isFaceVariant(pet.face) ? pet.face : "pebble"} mood={pet.mood === "sad" ? "oops" : pet.mood === "calm" ? "idle" : "happy"} size={64} />
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold">{pet.name || tx({ ru: "Ваш вион", en: "Your vion", kk: "Сіздің вион" })}</span>
          <span className="mt-0.5 block text-sm text-muted">{tx({ ru: "Кормите его каждый день: за 30 дней заботы он приносит вубли, бейджи и Premium", en: "Feed it every day: thirty days of care bring vubles, badges and Premium", kk: "Күн сайын тамақтандырыңыз: 30 күн қамқорлық вубль, белгі және Premium әкеледі" })}</span>
          <span className="mt-2.5 block h-2 overflow-hidden rounded-full bg-subtle"><span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${pet.joy}%` }} /></span>
        </span>
      </button>
      {cards}
      {sheet}
    </section>
  );
}
