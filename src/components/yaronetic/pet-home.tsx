import { Bell, Check, Gift, Heart, Pencil, ShoppingBag, Sparkles, Wand2, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { FoodArt, FoodBuy, type FoodRow } from "./food-shop";
import { FACE_COLORS, isFaceVariant, type FaceMood, type FaceVariant } from "./model-face";
import { lookColors, lookMouth, PetFace } from "./look-face";
import { setWornLook } from "./worn-look";
import { LookPanel } from "./look-panel";
import { PageLoader } from "./page-loader";
import { TopupSheet } from "./topup-sheet";
import { VubleIcon } from "./vuble-coin";
import { saveAiSettings } from "@/lib/ai/ai-settings";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { fmtVub } from "@/lib/pay/format";
import { actPet, getPet, getPetLook } from "@/lib/pet/pet";
import type { LookCode } from "@/lib/pet/look-core";
import { foodOf, FULL_JOY, type FoodId } from "@/lib/pet/pet-core";
import type { PetAnswer, PetGift } from "@/lib/pet/pet.server";
import "./face-stage.css";
import "./pet-home.css";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("vv-reduce-motion") || document.documentElement.classList.contains("vv-lowend");
const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The home of the pet: it is fed from the tray, stroked by a finger and shows how it feels. */
export function PetHome({ onClose }: { onClose: () => void }) {
  const tx = useTx(), navigate = useNavigate();
  const [pet, setPet] = useState<PetAnswer | null>(null), [failed, setFailed] = useState(false);
  const [mood, setMood] = useState<FaceMood | null>(null), [chew, setChew] = useState(false), [want, setWant] = useState(false), [plus, setPlus] = useState<{ sum: number; at: number } | null>(null);
  const [gift, setGift] = useState<PetGift | null>(null), [pick, setPick] = useState<FoodId | null>(null), [need, setNeed] = useState<number | null>(null);
  const [looks, setLooks] = useState(false), [job, setJob] = useState<{ id: string; code: LookCode } | null>(null);
  const [way, setWay] = useState(false), [held, setHeld] = useState<FoodId | null>(null);
  const stage = useRef<HTMLDivElement>(null), actor = useRef<HTMLDivElement>(null), ghost = useRef<HTMLDivElement>(null), busy = useRef(false), alive = useRef(true), close = useRef(onClose);
  close.current = onClose;
  const load = () => getPet().then((next) => { if (alive.current) { setPet(next); setFailed(false); } }).catch(() => { if (alive.current) setFailed(true); });
  useEffect(() => {
    alive.current = true;
    void load();
    const back = pushBackLayer(() => close.current());
    // Joy falls by itself: the open screen is refreshed now and then.
    const timer = window.setInterval(() => { if (!document.hidden && !busy.current) void load(); }, 120_000);
    return () => { alive.current = false; back(); window.clearInterval(timer); };
  }, []);
  const face: FaceVariant = pet && isFaceVariant(pet.face) ? pet.face : "pebble", look = job?.code.length ? job.code : pet?.look?.code ?? null, [light, , shade] = look ? lookColors(look) : FACE_COLORS[face];
  const usual: FaceMood = !pet ? "idle" : pet.mood === "sad" ? "oops" : "idle", shown = mood ?? (job && !job.code.length ? "think" : usual);
  const said = (err: unknown) => { haptic("error"); toast.error(err instanceof Error && /^[А-ЯЁ]/.test(err.message) ? err.message : tx({ ru: "Не получилось. Проверьте связь", en: "It did not work. Check the connection", kk: "Болмады. Байланысты тексеріңіз" })); };
  const glad = async (ms: number) => { setMood("happy"); await rest(ms); if (alive.current) setMood(null); };

  /** The point between the lips of the figure, wherever it stands now. */
  const mouth = () => { const box = actor.current?.getBoundingClientRect(); return box ? { x: box.left + box.width / 2, y: box.top + box.height * (look ? lookMouth(look) : .625) } : { x: innerWidth / 2, y: innerHeight / 2 }; };
  async function fly(id: FoodId, from: { x: number; y: number }) {
    const node = document.createElement("img");
    node.src = `/food/${id}.webp`; node.className = "pth-fly"; node.alt = "";
    stage.current?.append(node);
    const to = mouth(), top = Math.min(from.y, to.y) - 90;
    try {
      await node.animate([
        { left: `${from.x}px`, top: `${from.y}px`, transform: "scale(.7)", easing: "cubic-bezier(.2,.7,.4,1)" },
        { left: `${(from.x + to.x) / 2}px`, top: `${top}px`, transform: "scale(1.15) rotate(-14deg)", offset: .55, easing: "cubic-bezier(.5,0,.8,.5)" },
        { left: `${to.x}px`, top: `${to.y}px`, transform: "scale(.85) rotate(6deg)" },
      ], { duration: 520, fill: "forwards" }).finished;
      setWant(false); setChew(true);
      // Three bites: each takes a part away and throws a few crumbs.
      for (const [size, cut] of [[.72, 30], [.5, 55], [0, 100]] as const) {
        haptic("light");
        for (let at = 0; at < 6; at++) {
          const crumb = document.createElement("span"), angle = Math.PI * (.1 + at * .16);
          crumb.className = "pth-crumb"; crumb.style.background = at % 2 ? "#ffd9a0" : light; crumb.style.left = `${to.x}px`; crumb.style.top = `${to.y}px`;
          stage.current?.append(crumb);
          void crumb.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${Math.cos(angle) * (30 + at * 9)}px, ${Math.sin(angle) * 34 + 40}px) rotate(220deg)`, opacity: 0 }], { duration: 620, easing: "ease-out" }).finished.then(() => crumb.remove(), () => crumb.remove());
        }
        await node.animate([{ transform: `scale(${size})`, clipPath: `inset(${cut * .3}% ${cut * .45}% 0 0)`, opacity: size ? 1 : 0 }], { duration: 150, fill: "forwards" }).finished;
        await rest(110);
      }
    } catch { /* the screen was closed in the middle of a meal */ } finally { node.remove(); }
  }
  async function feed(id: FoodId, from: { x: number; y: number }) {
    const food = pet?.foods.find((item) => item.id === id);
    if (!pet || !food || busy.current) return;
    if (!food.count) { setPick(id); return; }
    if (pet.full) { haptic("warning"); toast(tx({ ru: "Он сыт и доволен. Приходите попозже", en: "It is full and happy. Come back later", kk: "Ол тоқ әрі риза. Кейінірек келіңіз" })); void glad(1_200); return; }
    busy.current = true;
    const show = calm() ? Promise.resolve() : (setWant(true), fly(id, from));
    try {
      const [next] = await Promise.all([actPet({ data: { action: "feed", food: id } }), show]);
      if (!alive.current) return;
      setChew(false); setWant(false); setPet(next);
      if (next.gained) setPlus({ sum: next.gained, at: Date.now() });
      haptic("success");
      const first = next.gifts?.[0];
      await glad(first ? 700 : 1_300);
      if (first) setGift(first);
    } catch (err) { await show.catch(() => undefined); setChew(false); setWant(false); said(err); void load(); } finally { busy.current = false; }
  }
  // A look that is being drawn: what is ready of it is put on the pet at once, piece by piece.
  const drawn = job?.id ?? pet?.drawing ?? null;
  useEffect(() => {
    if (!drawn) return;
    let on = true, missed = 0;
    setJob((old) => (old?.id === drawn ? old : { id: drawn, code: [] }));
    const watch = async () => {
      while (on) {
        await rest(900);
        if (!on) return;
        try {
          const next = await getPetLook({ data: drawn });
          missed = 0;
          if (!on) return;
          if (next.state === "drawing") { setJob((old) => (next.code.length > (old?.code.length ?? 0) || next.code.length === 0 ? { id: drawn, code: next.code } : old)); continue; }
          on = false;
          if (next.state === "ready") { setPet((old) => old && { ...old, drawing: null, look: { id: next.id, title: next.title, code: next.code } }); setJob(null); haptic("success"); void glad(2_600); }
          else { setPet((old) => old && { ...old, drawing: null }); setJob(null); haptic("error"); toast.error(next.error); }
        } catch (err) { missed += 1; if (missed > 12) { on = false; setPet((old) => old && { ...old, drawing: null }); setJob(null); said(err); } else await rest(1_500); }
      }
    };
    void watch();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn]);
  async function wear(id: string, code: LookCode | null) {
    try { const next = await actPet({ data: { action: "look-wear", id } }); if (alive.current) { setPet(next); if (code) void glad(1_300); } haptic("success"); } catch (err) { said(err); throw err; }
  }
  // Whatever it wears here it wears everywhere: beside the answers, in a call, in the settings.
  useEffect(() => { if (pet) setWornLook(pet.look); }, [pet]);
  async function choose(next: FaceVariant) {
    const before = pet;
    setPet((old) => old && { ...old, face: next, look: null });
    try { await saveAiSettings({ data: { face: next } }); window.dispatchEvent(new CustomEvent("vv-face", { detail: next })); haptic("success"); void glad(1_300); } catch (err) { setPet(before); said(err); throw err; }
  }
  async function dropLook(id: string) { try { const next = await actPet({ data: { action: "look-drop", id } }); if (alive.current) setPet(next); } catch (err) { said(err); } }
  async function stroke() {
    if (!pet || busy.current) return;
    haptic("light");
    void glad(1_600);
    if (!pet.strokes || pet.full) return;
    busy.current = true;
    try { const next = await actPet({ data: { action: "stroke" } }); if (alive.current) { setPet(next); if (next.gained) setPlus({ sum: next.gained, at: Date.now() }); if (next.gifts?.[0]) setGift(next.gifts[0]); } } catch { /* a stroke is not worth an error */ } finally { busy.current = false; }
  }
  async function act(data: { action: string; name?: string; on?: boolean }) {
    if (busy.current) return;
    busy.current = true;
    try { const next = await actPet({ data }); if (alive.current) setPet(next); haptic("success"); } catch (err) { said(err); } finally { busy.current = false; }
  }

  // ---------- the finger on the figure ----------
  const grip = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const turn = (x: number, y: number, slow: boolean) => {
    const node = stage.current;
    if (!node) return;
    node.style.setProperty("--rx", String(Math.max(-34, Math.min(34, x)))); node.style.setProperty("--ry", String(Math.max(-16, Math.min(16, y))));
    const body = node.querySelector<HTMLElement>(".fs-body");
    if (body) body.style.transition = slow ? "transform .7s cubic-bezier(.2,1.4,.4,1)" : "none";
  };
  const down = (event: PointerEvent) => { grip.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); };
  const move = (event: PointerEvent) => { const from = grip.current; if (!from) return; const x = event.clientX - from.x, y = event.clientY - from.y; if (Math.hypot(x, y) > 8) from.moved = true; turn(x / 5, y / 9, false); };
  const up = () => { if (grip.current && !grip.current.moved) void stroke(); grip.current = null; turn(0, 0, true); };

  // ---------- food carried by hand ----------
  const carry = useRef<{ id: FoodId; x: number; y: number; up: boolean } | null>(null), skip = useRef(false);
  const place = (x: number, y: number) => { if (ghost.current) { ghost.current.style.left = `${x}px`; ghost.current.style.top = `${y}px`; } };
  const take = (event: PointerEvent, food: FoodRow) => { skip.current = false; if (food.count && !busy.current) carry.current = { id: food.id, x: event.clientX, y: event.clientY, up: false }; };
  const lead = (event: PointerEvent) => {
    const now = carry.current;
    if (!now) return;
    if (!now.up && now.y - event.clientY > 14 && now.y - event.clientY > Math.abs(event.clientX - now.x)) { now.up = true; event.currentTarget.setPointerCapture(event.pointerId); setHeld(now.id); setWant(true); }
    if (now.up) { place(event.clientX, event.clientY); requestAnimationFrame(() => place(event.clientX, event.clientY)); const to = mouth(); turn((event.clientX - to.x) / 7, (event.clientY - to.y) / 14, false); }
  };
  const drop = (event: PointerEvent, cancelled = false) => {
    const now = carry.current;
    carry.current = null;
    if (!now?.up) return;
    skip.current = true; setHeld(null); setWant(false); turn(0, 0, true);
    const tray = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!cancelled && tray && event.clientY < tray.top - 10) void feed(now.id, { x: event.clientX, y: event.clientY });
  };

  const name = pet?.name || tx({ ru: "Вион", en: "Vion", kk: "Вион" });
  const hint = !pet ? "" : pet.caredToday ? tx({ ru: `День ${pet.path.day} засчитан. До завтра!`, en: `Day ${pet.path.day} is counted. See you tomorrow!`, kk: `${pet.path.day}-күн есептелді. Ертеңге дейін!` })
    // It does not eat while it is full, so the advice is to come later, and when.
    : pet.full ? ((hours) => tx({ ru: `Он сыт. Угостите через ${hours} ч, и день засчитан`, en: `It is full. Feed it in ${hours} h and the day counts`, kk: `Ол тоқ. ${hours} сағаттан кейін тамақ беріңіз, күн есептеледі` }))(Math.max(1, Math.ceil((pet.joy - FULL_JOY) / pet.fallPerHour)))
    : pet.joy >= pet.good ? tx({ ru: "Угостите его чем-нибудь, и день засчитан", en: "Give it something to eat and the day counts", kk: "Бірдеңе жегізіңіз, күн есептеледі" })
      : tx({ ru: `До хорошего дня ещё ${Math.ceil(pet.good - pet.joy)} радости`, en: `${Math.ceil(pet.good - pet.joy)} more joy makes a good day`, kk: `Жақсы күнге дейін тағы ${Math.ceil(pet.good - pet.joy)} қуаныш` });
  const chosen = pet?.foods.find((food) => food.id === pick && food.price !== null);
  // What is in stock stands first, then what can be bought.
  const tray = pet ? [...pet.foods.filter((food) => food.count > 0), ...pet.foods.filter((food) => !food.count && food.price !== null)] : [];

  return createPortal(<>
    <div ref={stage} className="fs pth" data-mood={shown} data-chew={chew} data-want={want} data-look={looks} data-drawing={job !== null} role="dialog" aria-modal="true" aria-label={name} style={{ "--fs-light": light, "--fs-shade": shade, pointerEvents: "auto" } as CSSProperties}>
      <div className="pth-head">
        <div className="pth-line">
          <button type="button" className="press pth-name" onClick={() => setWay(true)}>{name}</button>
          {pet ? <button type="button" className="press pth-way" onClick={() => setWay(true)}><Sparkles size={17} aria-hidden="true" />{tx({ ru: `День ${pet.path.day} из ${pet.path.days}`, en: `Day ${pet.path.day} of ${pet.path.days}`, kk: `${pet.path.day}/${pet.path.days} күн` })}</button> : null}
          <button type="button" autoFocus className="press fs-round shrink-0" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X className="size-5" /></button>
        </div>
        {pet ? <div>
          <div className="mb-1.5 flex items-center justify-between text-sm font-semibold"><span className="flex items-center gap-1.5"><Heart size={16} fill="currentColor" aria-hidden="true" />{tx({ ru: "Радость", en: "Joy", kk: "Қуаныш" })}</span><span className="tabular-nums">{Math.round(pet.joy)}</span></div>
          <div className="pth-joy" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pet.joy)} aria-label={tx({ ru: "Радость", en: "Joy", kk: "Қуаныш" })}><i style={{ width: `${pet.joy}%` }} /><b style={{ left: `${pet.good}%` }} /></div>
          <p className="pth-hint mt-2" aria-live="polite">{hint}</p>
        </div> : null}
      </div>
      {!pet ? <div className="grid flex-1 place-items-center">{failed ? <button type="button" className="press fs-pill" onClick={() => void load()}>{tx({ ru: "Не загрузилось. Повторить", en: "Did not load. Try again", kk: "Жүктелмеді. Қайталау" })}</button> : <PageLoader compact />}</div> : <>
        <div className="fs-room" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="fs-floor" />
          <div ref={actor} className="fs-actor">
            <div className="fs-mirror"><PetFace variant={face} look={look} mood={chew ? "talk" : shown} size={300} /></div>
            <div className="fs-shadow" />
            <div className="fs-body"><div className="fs-move"><PetFace variant={face} look={look} fresh={job !== null} mood={chew || want ? "talk" : shown} size={300} /></div><div className="fs-shine" /></div>
            {shown === "happy" ? Array.from({ length: 10 }, (_, at) => <i key={at} className="fs-bit" style={{ left: "48%", top: "34%", animationDelay: `${(at % 5) * .12}s`, "--fs-bit": at % 2 ? light : "#fff", "--bx": `${Math.cos(at * .63) * 11}rem`, "--by": `${-Math.abs(Math.sin(at * .63 + .4)) * 9 - 2}rem` } as CSSProperties} />) : null}
            {plus ? <span key={plus.at} className="pth-plus" onAnimationEnd={() => setPlus(null)}>+{plus.sum}</span> : null}
          </div>
        </div>
        {looks ? <LookPanel face={face} drawing={job !== null} parts={job?.code.length ?? 0} said={said} onDraw={(id) => setJob({ id, code: [] })} onWear={wear} onDrop={dropLook} onFace={choose} onClose={() => setLooks(false)} /> : <>
        <div className="pth-tray">
          {pet.treat ? <button type="button" className="press pth-food" data-treat="true" onClick={() => void act({ action: "treat" })}><FoodArt id={pet.treat} /><span className="flex items-center justify-center gap-1 font-semibold"><Gift size={13} aria-hidden="true" />{tx({ ru: "Подарок", en: "Gift", kk: "Сыйлық" })}</span></button> : null}
          {tray.map((food) => <button key={food.id} type="button" className="press pth-food" data-none={!food.count} aria-label={`${tx(foodOf(food.id)!.title)}: ${food.count}`}
            onPointerDown={(event) => take(event, food)} onPointerMove={lead} onPointerUp={(event) => drop(event)} onPointerCancel={(event) => drop(event, true)}
            onClick={(event) => { if (skip.current) { skip.current = false; return; } const box = event.currentTarget.getBoundingClientRect(); void feed(food.id, { x: box.left + box.width / 2, y: box.top + 34 }); }}>
            <FoodArt id={food.id} />{pet.favorite === food.id ? <Heart className="pth-love" size={14} fill="currentColor" aria-label={tx({ ru: "Любимое", en: "Favourite", kk: "Сүйіктісі" })} /> : null}
            {food.count ? <><span className="pth-count tabular-nums">{food.count}</span><span className="block truncate">+{food.joy}</span></> : <span className="flex items-center justify-center gap-1 tabular-nums"><VubleIcon />{fmtVub(food.price ?? 0)}</span>}
          </button>)}
        </div>
        <div className="pth-foot">
          <button type="button" className="press flex items-center justify-center gap-2" onClick={() => { onClose(); void navigate({ to: "/", search: { place: "shop", s: "food" } }); }}><ShoppingBag size={19} aria-hidden="true" />{tx({ ru: "Еда", en: "Food", kk: "Тағам" })}</button>
          <button type="button" className="press flex items-center justify-center gap-2" onClick={() => setLooks(true)}><Wand2 size={19} aria-hidden="true" />{tx({ ru: "Внешность", en: "Look", kk: "Келбеті" })}</button>
        </div></>}
      </>}
      {held ? <div ref={ghost} className="pth-fly"><FoodArt id={held} className="size-24" /></div> : null}
      {gift ? <div className="pth-gift"><div role="alertdialog" aria-label={tx({ ru: "Награда", en: "Reward", kk: "Сыйлық" })}>
        <div className="mx-auto grid size-24 place-items-center"><PetFace variant={face} look={look} mood="happy" size={96} /></div>
        <h2 className="mt-3 text-2xl font-bold">{tx({ ru: `${gift.day} дней заботы`.replace("3 дней", "3 дня").replace("21 дней", "21 день"), en: `${gift.day} days of care`, kk: `${gift.day} күн қамқорлық` })}</h2>
        <p className="mt-2 text-base">{gift.premiumDays ? tx({ ru: `Premium на ${gift.premiumDays} дней уже включён.`, en: `Premium for ${gift.premiumDays} days is on.`, kk: `Premium ${gift.premiumDays} күнге қосылды.` }) : tx({ ru: `В кошелёк пришло ${gift.vubli} вублей.`, en: `${gift.vubli} vubles are in the wallet.`, kk: `Әмиянға ${gift.vubli} вубль түсті.` })}{gift.badge ? tx({ ru: " Бейдж появился в вашем профиле.", en: " The badge is in your profile.", kk: " Белгі профиліңізде пайда болды." }) : ""}</p>
        <button type="button" autoFocus className="press mt-5 min-h-12 w-full rounded-2xl bg-[#14151a] font-semibold text-white" onClick={() => { setGift(null); window.dispatchEvent(new Event("vv-wallet-refresh")); if (gift.premiumDays) window.dispatchEvent(new Event("vv-premium-refresh")); }}>{tx({ ru: "Отлично", en: "Great", kk: "Керемет" })}</button>
      </div></div> : null}
    </div>
    {pet && way ? <WaySheet pet={pet} onClose={() => setWay(false)} onName={(next) => void act({ action: "name", name: next })} onRemind={(on) => void act({ action: "remind", on })} /> : null}
    {pet && chosen ? <FoodBuy food={chosen} favorite={pet.favorite === chosen.id} balance={pet.balance} onClose={() => setPick(null)} onTopup={(short) => { setPick(null); setNeed(short); }} onBought={() => { setPick(null); void load(); }} /> : null}
    <TopupSheet open={need !== null} needVub={need ?? undefined} returnTo="shop" onClose={() => setNeed(null)} onPaid={() => void load()} />
  </>, document.body);
}

/** The way of thirty days: what is given and when, the name and the evening reminder. */
function WaySheet({ pet, onClose, onName, onRemind }: { pet: PetAnswer; onClose: () => void; onName: (name: string) => void; onRemind: (on: boolean) => void }) {
  const tx = useTx();
  const [name, setName] = useState(pet.name), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => pushBackLayer(() => close.current()), []);
  const save = () => { if (name.trim() !== pet.name) onName(name.trim()); };
  return createPortal(<div className="vv-sheet-scrim fixed inset-0 z-[225] flex items-end sm:items-center sm:justify-center" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={tx({ ru: "Дни заботы", en: "Days of care", kk: "Қамқорлық күндері" })} className="vv-sheet max-h-[90dvh] w-full overflow-y-auto px-5 pt-5 sm:max-w-md" onClick={(event) => event.stopPropagation()}>
      <h2 className="text-xl font-semibold">{tx({ ru: "Дни заботы", en: "Days of care", kk: "Қамқорлық күндері" })}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{tx({ ru: `Покормите виона и доведите радость до ${pet.good}: день засчитан. Пропуски прощаются, пока есть дни отдыха. Сейчас их ${pet.path.rests}.`, en: `Feed the vion and bring its joy to ${pet.good}: the day counts. Missed days are forgiven while there are days of rest. Now there are ${pet.path.rests}.`, kk: `Вионды тамақтандырып, қуанышын ${pet.good}-ге жеткізіңіз: күн есептеледі. Демалыс күндері болса, өткізіп алу кешіріледі. Қазір ${pet.path.rests}.` })}</p>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-subtle"><div className="h-full rounded-full bg-accent" style={{ width: `${(pet.path.day / pet.path.days) * 100}%` }} /></div>
      <ol className="mt-3">{pet.path.marks.map((mark) => <li key={mark.day} className="flex min-h-14 items-center gap-3 border-b border-line last:border-0">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${mark.done ? "bg-accent text-accent-fg" : "bg-subtle"}`}>{mark.done ? <Check size={19} aria-label={tx({ ru: "Получено", en: "Given", kk: "Алынды" })} /> : mark.day}</span>
        <span className="min-w-0 flex-1 text-sm"><span className="block font-medium">{mark.premiumDays ? tx({ ru: `Premium на ${mark.premiumDays} дней`, en: `Premium for ${mark.premiumDays} days`, kk: `Premium ${mark.premiumDays} күнге` }) : tx({ ru: `${mark.vubli} вублей`, en: `${mark.vubli} vubles`, kk: `${mark.vubli} вубль` })}</span>{mark.badge ? <span className="block text-muted">{mark.badge === "pet-week" ? tx({ ru: "и бейдж «Заботливый друг»", en: "and the “Caring friend” badge", kk: "және «Қамқор дос» белгісі" }) : tx({ ru: "и бейдж «Лучший друг виона»", en: "and the “Vion's best friend” badge", kk: "және «Вионның ең жақсы досы» белгісі" })}</span> : null}</span>
        <span className="text-sm text-muted">{tx({ ru: `день ${mark.day}`, en: `day ${mark.day}`, kk: `${mark.day}-күн` })}</span>
      </li>)}</ol>
      <p className="mt-2 text-xs leading-relaxed text-muted">{pet.verified ? tx({ ru: "Premium за заботу даётся раз в три месяца, в остальные круги вместо него 300 вублей.", en: "Premium for care comes once in three months; the other rounds give 300 vubles instead.", kk: "Қамқорлық үшін Premium үш айда бір рет беріледі, басқа айналымдарда оның орнына 300 вубль." }) : tx({ ru: "Чтобы получить Premium, а не 300 вублей, подтвердите почту в профиле.", en: "Confirm your email in the profile to get Premium instead of 300 vubles.", kk: "300 вубльдің орнына Premium алу үшін профильде поштаны растаңыз." })}</p>
      <label className="mt-4 flex min-h-12 items-center gap-3 rounded-2xl bg-subtle px-4"><Pencil size={17} className="text-muted" aria-hidden="true" /><input className="min-w-0 flex-1 bg-transparent py-3 outline-none" value={name} maxLength={16} placeholder={tx({ ru: "Дайте ему имя", en: "Give it a name", kk: "Оған ат қойыңыз" })} onChange={(event) => setName(event.target.value)} onBlur={save} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
      <button type="button" role="switch" aria-checked={pet.remind} className="press mt-2 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-subtle px-4 text-left text-sm" onClick={() => onRemind(!pet.remind)}><Bell size={17} className="text-muted" aria-hidden="true" /><span className="flex-1">{tx({ ru: "Напоминать вечером, если серия под угрозой", en: "Remind me in the evening if the streak is at risk", kk: "Серия үзілуі мүмкін болса, кешке еске салу" })}</span><span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${pet.remind ? "bg-accent" : "bg-line-strong"}`}><span className={`absolute top-1 size-5 rounded-full bg-white transition-[left] ${pet.remind ? "left-6" : "left-1"}`} /></span></button>
    </div>
  </div>, document.body);
}
