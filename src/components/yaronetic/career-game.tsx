import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BookOpen, Check, ChevronLeft, ClipboardList, Lock, Shirt, TrendingUp, Trophy, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { PersonFace } from "@/components/yaronetic/person-face";
import {
  awayMs, careerFace, critEvery, DAY_GOALS, DAY_VUB, dayDone, dayPay, ENDS, GEAR, gearCost, money, notesOpen, ORDERS, orderPay, perSecond, perTap, ready, RUSH, rushing, rushPower, STAGES, stageOf, tapPay, UPGRADES, upgradeCost, VIP_EVERY,
  type Career, type Upgrade, type Words,
} from "@/lib/career/career";
import { careerTop, type CareerLeader } from "@/lib/career/career.fn";
import { useCareer } from "@/lib/career/use-career";
import { haptic } from "@/lib/haptic";
import { useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { CareerBook } from "./career-book";
import { calm, useVova, VovaFigure } from "./career-vova";
import { VubleIcon } from "./vuble-coin";
import "./career.css";

const thing = (id: string) => `/career/i-${id}.webp`;
const NOTES_KEY = "vv:career-notes";

/** The own gesture of every place: how he moves, what flies out of his hands and from where (percent of the figure). */
const TRICKS: { move: "tired" | "lift" | "shine" | "swing" | "bow" | "shake" | "raise"; prop: string; x: number; y: number; word?: Words }[] = [
  { move: "tired", prop: "cup", x: 66, y: 62 }, { move: "lift", prop: "bill", x: 62, y: 38 }, { move: "shine", prop: "star", x: 49, y: 45 }, { move: "swing", prop: "tray", x: 40, y: 47 }, { move: "shine", prop: "star", x: 58, y: 40 },
  { move: "bow", prop: "glass", x: 26, y: 26 }, { move: "shake", prop: "shaker", x: 27, y: 26 }, { move: "shake", prop: "tongs", x: 24, y: 28 }, { move: "bow", prop: "notebook", x: 36, y: 55 },
  { move: "raise", prop: "headset", x: 50, y: 16, word: { ru: "Банкет готов!", en: "The banquet is ready!", kk: "Банкет дайын!" } }, { move: "raise", prop: "tablet", x: 30, y: 38 }, { move: "raise", prop: "cloche", x: 22, y: 26 },
  { move: "raise", prop: "chart", x: 58, y: 40 }, { move: "raise", prop: "star", x: 68, y: 52 }, { move: "raise", prop: "pin", x: 28, y: 22, word: { ru: "За мечту!", en: "To the dream!", kk: "Арман үшін!" } },
];
const MOVES: Record<string, Keyframe[]> = {
  tired: [{ transform: "none" }, { transform: "scale(1.02,.95)" }, { transform: "scale(.99,1.02)" }, { transform: "none" }],
  lift: [{ transform: "none" }, { transform: "scale(1.06,.9)" }, { transform: "translateY(-3%) scale(.97,1.05)" }, { transform: "none" }],
  shine: [{ transform: "none" }, { transform: "rotate(-2deg)" }, { transform: "rotate(2deg)" }, { transform: "none" }],
  swing: [{ transform: "none" }, { transform: "translateX(-4%) rotate(-3deg)" }, { transform: "translateX(4%) rotate(3deg)" }, { transform: "none" }],
  bow: [{ transform: "none" }, { transform: "rotate(5deg) scale(1.01,.95)" }, { transform: "rotate(5deg) scale(1.01,.95)" }, { transform: "none" }],
  shake: [{ transform: "none" }, { transform: "rotate(-3deg)" }, { transform: "rotate(3deg)" }, { transform: "rotate(-3deg)" }, { transform: "rotate(3deg)" }, { transform: "none" }],
  raise: [{ transform: "none" }, { transform: "scale(1.03,.96)" }, { transform: "translateY(-2.5%) scale(.98,1.04)" }, { transform: "translateY(-2%)" }, { transform: "none" }],
};
const POP = "cubic-bezier(.34, 1.56, .64, 1)";

export function CareerGame({ onBack, sound, onSound }: { onBack: () => void; sound: boolean; onSound: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const cash = (value: number) => money(value, lang);
  const [tab, setTab] = useState<"team" | "wear" | "shift" | "story" | "top">("team");
  const [story, setStory] = useState<"meet" | "up" | "end" | null>(null);
  const [fresh, setFresh] = useState(0);
  const paid = useCallback((vub: number) => { toast.success(tx({ ru: `+${vub} вублей на счёт`, en: `+${vub} Vubli to your balance`, kk: `Шотқа +${vub} вубль` })); }, [tx]);
  const { state, away, trouble, tap, perform, clock, retry, welcome } = useCareer(paid);
  const { figure, way, play, move, feel, walk } = useVova(sound);
  const air = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const nextTrick = useRef(18);
  const lastShow = useRef(0);
  const [read, setRead] = useState(() => { try { return Number(localStorage.getItem(NOTES_KEY)) || 0; } catch { return 0; } });
  useEffect(() => { lastTap.current = Date.now(); }, []);

  // A person who has only come sees the beginning of the story.
  const started = state ? state.taps > 0 || state.branches > 0 : null;
  useEffect(() => { if (started === false) setStory("meet"); }, [started]);

  const fly = useCallback((node: { text?: string; prop?: string; big?: boolean }, x: number, y: number, spread = 0) => {
    const box = air.current;
    if (!box || box.childElementCount > 26) return;
    const one = document.createElement(node.prop ? "img" : "span");
    one.className = node.prop ? "cr-fly-thing" : "cr-fly";
    if (node.big) one.dataset.big = "";
    if (one instanceof HTMLImageElement) { one.src = thing(node.prop!); one.alt = ""; } else one.textContent = node.text ?? "";
    one.style.left = `${x}%`; one.style.top = `${y}%`;
    box.append(one);
    const still = calm(), dx = (Math.random() - .5) * (spread || 60);
    const run = one.animate(still ? [{ opacity: 1 }, { opacity: 0 }] : node.prop
      ? [{ transform: "translate(-50%,-50%) scale(.4)", opacity: 0 }, { transform: `translate(calc(-50% + ${dx * .6}px),-160%) scale(1)`, opacity: 1, offset: .35 }, { transform: `translate(calc(-50% + ${dx}px),60%) scale(.8)`, opacity: 0 }]
      : [{ transform: "translate(-50%,0) scale(.7)", opacity: 0 }, { transform: `translate(calc(-50% + ${dx * .4}px),-60%) scale(1.1)`, opacity: 1, offset: .2 }, { transform: `translate(calc(-50% + ${dx}px),-320%) scale(1)`, opacity: 0 }],
    { duration: node.big ? 1_000 : 760, easing: "ease-out" });
    run.onfinish = run.oncancel = () => one.remove();
  }, []);
  const burst = useCallback((props: string[], count: number) => { if (!calm()) for (let i = 0; i < count; i += 1) fly({ prop: props[i % props.length]! }, 30 + Math.random() * 40, 35 + Math.random() * 35, 260); }, [fly]);

  const trick = useCallback((stage: number) => {
    const one = TRICKS[stage - 1]!;
    move(MOVES[one.move]!, 760);
    fly(one.prop === "chart" ? { text: "↗", big: true } : one.prop === "star" ? { text: "✦", big: true } : { prop: one.prop }, one.x, one.y);
    if (one.word) fly({ text: tx(one.word), big: true }, 50, 14);
  }, [fly, move, tx]);

  // Nobody taps: he lives by himself. He walks about, does what his place does, and a tired beginner may even cry.
  const stage = state?.stage ?? 1;
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (document.hidden || now - lastTap.current < 7_000 || now - lastShow.current < 8_000) return;
      lastShow.current = now;
      const luck = Math.random();
      if (luck < .55) { const side = Math.random() < .5 ? -1 : 1, far = 14 + Math.random() * 12; walk([0, side * far, side * -far * .6, 0]); }
      else if (luck < .8) trick(stage);
      else feel(stage <= 4 && luck > .9 ? "cry" : "laugh", now - lastTap.current > 60_000);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [stage, trick, walk, feel]);

  // A new note of Vova: he says so on the scene, and the tab of the book keeps a dot until it is opened.
  const notes = state ? notesOpen(state) : 0;
  const seenNotes = useRef<number | null>(null);
  useEffect(() => {
    if (!state) return;
    if (seenNotes.current !== null && notes > seenNotes.current) { fly({ text: tx({ ru: "Новая запись в книге", en: "A new note in the book", kk: "Кітапта жаңа жазба" }), big: true }, 50, 24); play("page"); }
    seenNotes.current = notes;
  }, [notes, state, fly, play, tx]);
  useEffect(() => {
    if (tab !== "story" || !notes) return;
    setRead(notes);
    try { localStorage.setItem(NOTES_KEY, String(notes)); } catch { /* private mode */ }
  }, [tab, notes]);

  function hit(x = 50, y = 36) {
    const before = state;
    const next = tap();
    if (!before || !next) return;
    lastTap.current = Date.now();
    const pay = tapPay(before, next.taps), crit = next.taps % critEvery(before) === 0, rush = rushing(next.taps);
    fly({ text: `+${cash(pay)}`, big: crit }, x, y);
    play(crit ? "crit" : "tap", crit ? .4 : .16);
    // A touch of the head tickles.
    if (!crit && y < 14 && next.taps % 9 === 0) feel("laugh");
    else if (crit && next.taps % 3 === 0) feel("joy", true);
    if (rush && next.taps % 12 === 0) walk([0, 9, -9, 0], 1.7);
    if (crit) { haptic("medium"); burst(["bill", "coin"], 3); move([{ transform: "scale(1.12,.88)", filter: "brightness(1.35)" }, { transform: "translateY(-5%) scale(.94,1.1)", filter: "brightness(1.5)" }, { transform: "none", filter: "none" }], 400, POP); }
    else { haptic("light"); move([{ transform: "scale(1.08,.92)" }, { transform: `translateY(-2%) scale(.96,1.05) rotate(${rush ? (next.taps % 2 ? 3 : -3) : 0}deg)` }, { transform: "none" }], 165, POP); }
    if (next.taps % RUSH.every === RUSH.from) { fly({ text: tx({ ru: "Час пик!", en: "Rush hour!", kk: "Қарбалас шақ!" }), big: true }, 50, 20); haptic("success"); play("rush"); }
    else if (next.taps >= nextTrick.current) { nextTrick.current = next.taps + 22 + Math.floor(Math.random() * 14); trick(before.stage); }
  }
  function buy(kind: "buy" | "gear", id: string) {
    if (!perform({ t: kind, id })) return;
    haptic("selection"); burst([id], 3); play("buy"); feel("joy", kind === "buy");
  }
  function promote(pick: "a" | "b") {
    if (!perform({ t: "up", pick })) return;
    setStory(null); setFresh(Date.now()); haptic("success"); play("up"); burst(["coin", "bill"], 16);
    // In the new clothes he comes in from the door.
    window.setTimeout(() => { walk([-60, 0]); window.setTimeout(() => feel("joy"), 2_100); }, 80);
  }
  function serve(vip: boolean) {
    if (!perform({ t: "order" })) return;
    haptic("success"); play("order"); lastShow.current = Date.now();
    burst(["bill", "coin"], vip ? 12 : 5);
    walk([0, -30, 0], 1.25);
    if (vip) window.setTimeout(() => feel("laugh"), 1_750);
  }

  if (!state) return (
    <Shell>
      <header className="cr-head"><Back onBack={onBack} /></header>
      <div className="grid flex-1 place-items-center p-6 text-center text-sm">{trouble ? <div><p>{trouble}</p><button type="button" className="press cr-main mt-4" onClick={() => void retry()}>{tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}</button></div> : <span className="cr-wait" role="status" aria-label={tx({ ru: "Загрузка", en: "Loading", kk: "Жүктелуде" })} />}</div>
    </Shell>
  );

  const now = clock();
  const here = stageOf(state), next = STAGES[state.stage];
  const grown = ready(state), beat = state.taps % RUSH.every, rush = beat >= RUSH.from;
  const orderIn = Math.max(0, state.orderAt - now), vip = (state.orders + 1) % VIP_EVERY === 0;
  const goods = UPGRADES.some((one) => one.stage <= state.stage && (state.up[one.id] ?? 0) < one.max && state.cash >= upgradeCost(state, one));
  const wear = GEAR.some((one) => one.stage <= state.stage && !state.gear.includes(one.id) && state.cash >= gearCost(one));
  const tabs = [
    { id: "team", icon: TrendingUp, name: tx({ ru: "Улучшения", en: "Upgrades", kk: "Жақсарту" }), dot: goods }, { id: "wear", icon: Shirt, name: tx({ ru: "Гардероб", en: "Wardrobe", kk: "Гардероб" }), dot: wear },
    { id: "shift", icon: ClipboardList, name: tx({ ru: "Смена", en: "Shift", kk: "Ауысым" }), dot: dayDone(state) && !state.paid }, { id: "story", icon: BookOpen, name: tx({ ru: "Книга", en: "Book", kk: "Кітап" }), dot: notes > read }, { id: "top", icon: Trophy, name: tx({ ru: "Рейтинг", en: "Top", kk: "Рейтинг" }), dot: false },
  ] as const;

  return (
    <Shell>
      <section className="cr-scene" data-rush={rush || undefined} style={{ "--room": `url(/career/r-${here.room}.webp)` } as CSSProperties} aria-label={tx({ ru: "Карьера во Fusion Catering", en: "A career at Fusion Catering", kk: "Fusion Catering мансабы" })}>
        <header className="cr-head">
          <Back onBack={onBack} />
          <div className="cr-money"><img src={thing("coin")} alt="" /><div><b data-career-cash>{cash(state.cash)}</b><span>{tx({ ru: `${cash(perTap(state))} за тап · ${cash(perSecond(state))}/с`, en: `${cash(perTap(state))} a tap · ${cash(perSecond(state))}/s`, kk: `тапқа ${cash(perTap(state))} · ${cash(perSecond(state))}/с` })}</span></div></div>
          <button type="button" className="press cr-round" aria-pressed={sound} aria-label={tx({ ru: "Звуки игр", en: "Game sounds", kk: "Ойын дыбыстары" })} onClick={onSound}>{sound ? <Volume2 aria-hidden className="size-5" /> : <VolumeX aria-hidden className="size-5" />}</button>
        </header>
        <div className="cr-place">
          <p><b>{tx(here.name)}</b><span>{state.stage}/{STAGES.length}{state.branches ? ` · ${tx({ ru: "город", en: "city", kk: "қала" })} ${state.branches + 1}` : ""}</span></p>
          <div className="cr-bar" role="progressbar" aria-label={tx({ ru: "До повышения", en: "To the promotion", kk: "Жоғарылауға дейін" })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.floor((state.xp / here.goal) * 100))}><i style={{ transform: `scaleX(${Math.min(1, state.xp / here.goal)})` }} /></div>
          {grown ? null : <small>{cash(state.xp)} / {cash(here.goal)}</small>}
        </div>
        <button type="button" className="cr-hero" data-career-tap aria-label={tx({ ru: "Работать", en: "Work", kk: "Жұмыс істеу" })}
          onPointerDown={(event) => { if (event.button) return; const box = event.currentTarget.getBoundingClientRect(); hit(((event.clientX - box.left) / box.width) * 100, Math.max(8, ((event.clientY - box.top) / box.height) * 100 - 6)); }}
          onKeyDown={(event) => { if ((event.key === " " || event.key === "Enter") && !event.repeat) { event.preventDefault(); hit(); } }} onContextMenu={(event) => event.preventDefault()}>
          <span ref={way} className="cr-way"><span className="cr-idle"><VovaFigure key={state.stage} ref={figure} stage={state.stage} className={cn(fresh && Date.now() - fresh < 1_500 && "cr-arrive")} /></span></span>
          <div ref={air} className="cr-air" aria-hidden />
        </button>
        {orderIn === 0 ? <button type="button" className="press cr-order" data-vip={vip || undefined} onClick={() => serve(vip)}>
          <img src={thing(vip ? "cloche" : "etiquette")} alt="" /><span><b>{tx(ORDERS[state.orders % ORDERS.length]!)}</b><small>+{cash(orderPay(state))}</small></span></button> : null}
        <div className="cr-rush" data-on={rush || undefined}><span>{rush ? tx({ ru: `Час пик ×${rushPower(state)}`, en: `Rush hour ×${rushPower(state)}`, kk: `Қарбалас ×${rushPower(state)}` }) : tx({ ru: "До часа пик", en: "To the rush hour", kk: "Қарбаласқа дейін" })}</span><div><i style={{ transform: `scaleX(${rush ? 1 - (beat - RUSH.from) / (RUSH.every - RUSH.from) : beat / RUSH.from})` }} /></div></div>
        {grown ? <button type="button" className="press cr-up" onClick={() => setStory(next ? "up" : "end")}>{next ? tx({ ru: "Повышение!", en: "Promotion!", kk: "Жоғарылау!" }) : tx({ ru: "Новый город", en: "A new city", kk: "Жаңа қала" })}</button> : null}
        {trouble ? <p className="cr-trouble" role="status">{tx({ ru: "Нет связи. Прогресс отправится, когда она вернётся.", en: "No connection. Your progress will be sent when it is back.", kk: "Байланыс жоқ. Қосылғанда прогресс жіберіледі." })}</p> : null}
      </section>

      <section className="cr-desk">
        <nav className="cr-tabs">{tabs.map((one) => <button key={one.id} type="button" aria-pressed={tab === one.id} className="press" onClick={() => setTab(one.id)}><one.icon aria-hidden className="size-5" /><span>{one.name}</span>{one.dot ? <i aria-hidden /> : null}</button>)}</nav>
        <div className="cr-list">
          {tab === "team" ? UPGRADES.map((one) => <Good key={one.id} id={one.id} open={one.stage <= state.stage} name={tx(one.name)} note={effect(one, state, tx, cash)} level={state.up[one.id] ?? 0} full={(state.up[one.id] ?? 0) >= one.max} cost={upgradeCost(state, one)} cash={state.cash} text={cash} from={tx(STAGES[one.stage - 1]!.name)} onBuy={() => buy("buy", one.id)} />)
            : tab === "wear" ? <><p className="cr-note">{tx({ ru: "Каждая вещь навсегда даёт +10% ко всему доходу.", en: "Every thing adds 10% to all income for good.", kk: "Әр зат барлық табысқа мәңгі +10% қосады." })} {state.gear.length}/{GEAR.length}</p>{GEAR.map((one) => <Good key={one.id} id={one.id} open={one.stage <= state.stage} name={tx(one.name)} note={tx({ ru: "+10% к доходу", en: "+10% income", kk: "+10% табыс" })} full={state.gear.includes(one.id)} cost={gearCost(one)} cash={state.cash} text={cash} from={tx(STAGES[one.stage - 1]!.name)} onBuy={() => buy("gear", one.id)} />)}</>
              : tab === "shift" ? <Shift state={state} cash={cash} onTake={() => { if (perform({ t: "day" })) { haptic("success"); play("up"); feel("joy", true); burst(["coin", "bill"], 12); } }} />
                : tab === "story" ? <CareerBook state={state} onFeel={feel} onTurn={() => play("page")} /> : <Top />}
        </div>
      </section>

      {away && !story ? <Card onClose={welcome} title={tx({ ru: "Команда работала без вас", en: "The team worked without you", kk: "Команда сізсіз жұмыс істеді" })}>
        <img src={thing("bill")} alt="" className="cr-gift" /><p className="cr-sum">+{cash(away.sum)}</p>
        <p className="text-sm text-muted">{tx({ ru: `Смена длится до ${Math.round(awayMs(state) / 3_600_000)} ч. Увеличьте её улучшением «Сменный график».`, en: `A shift lasts up to ${Math.round(awayMs(state) / 3_600_000)} h. “Shift schedule” makes it longer.`, kk: `Ауысым ${Math.round(awayMs(state) / 3_600_000)} сағатқа дейін. Оны «Ауысым кестесі» ұзартады.` })}</p>
        <button type="button" className="press cr-main" onClick={() => { welcome(); burst(["coin", "bill"], 14); haptic("success"); play("coin"); feel("laugh"); }}>{tx({ ru: "Забрать", en: "Collect", kk: "Алу" })}</button>
      </Card> : null}
      {story === "meet" ? <Card onClose={() => setStory(null)} title={tx(STAGES[0]!.title)} room={STAGES[0]!.room} stage={1}>
        <p>{tx(STAGES[0]!.text)}</p><button type="button" className="press cr-main" onClick={() => { setStory(null); play("page"); walk([-60, 0]); }}>{tx({ ru: "Взяться за дело", en: "Get to work", kk: "Іске кірісу" })}</button>
      </Card> : null}
      {story === "up" && next ? <Card onClose={() => setStory(null)} title={tx(next.title)} room={next.room} stage={state.stage + 1}>
        <p className="cr-badge">{tx(next.name)}<span><VubleIcon className="size-4" />+{next.vub}</span></p><p>{tx(next.text)}</p>
        {(["a", "b"] as const).map((pick) => { const one = next[pick]!; return <button key={pick} type="button" className="press cr-pick" onClick={() => promote(pick)}><b>{tx(one.text)}</b><small>{one.gain === "cash" ? `+${cash(next.base * 60)}` : one.gain === "heart" ? tx({ ru: "Команда приносит на 4% больше", en: "The team earns 4% more", kk: "Команда 4% көп табады" }) : tx({ ru: "Тап приносит на 4% больше", en: "A tap earns 4% more", kk: "Тап 4% көп табады" })}</small></button>; })}
      </Card> : null}
      {story === "end" ? <Card onClose={() => setStory(null)} title={tx({ ru: "Мечта сбылась", en: "The dream came true", kk: "Арман орындалды" })} room="palace" stage={15}>
        <p>{tx(state.heart >= state.drive ? ENDS.heart : ENDS.drive)}</p><p>{tx({ ru: "Можно открыть Fusion Catering в новом городе: путь начнётся со столба с объявлением, но весь доход навсегда вырастет на 25%.", en: "You can open Fusion Catering in a new city: the road starts at the lamp post again, but all income grows by 25% for good.", kk: "Fusion Catering-ті жаңа қалада ашуға болады: жол қайта басталады, бірақ табыс мәңгі 25% өседі." })}</p>
        <button type="button" className="press cr-main" onClick={() => { if (perform({ t: "branch" })) { setStory("meet"); play("up"); } }}>{tx({ ru: "Открыть новый город", en: "Open a new city", kk: "Жаңа қала ашу" })}</button>
      </Card> : null}
    </Shell>
  );
}

const Shell = ({ children }: { children: ReactNode }) => <div className="cr-game" data-career>{children}</div>;
function Back({ onBack }: { onBack: () => void }) { const tx = useTx(); return <button type="button" onClick={onBack} className="press cr-round" aria-label={tx({ ru: "К списку игр", en: "Back to games", kk: "Ойындар тізіміне" })}><ChevronLeft aria-hidden className="size-5" /></button>; }

function effect(one: Upgrade, state: Career, tx: ReturnType<typeof useTx>, cash: (n: number) => string) {
  switch (one.kind) {
    case "tap": return tx({ ru: `Тап сильнее на ${one.value * 100}%`, en: `A tap is ${one.value * 100}% stronger`, kk: `Тап ${one.value * 100}% күштірек` });
    case "rate": return tx({ ru: `+${cash(perSecond({ ...state, up: { ...state.up, [one.id]: (state.up[one.id] ?? 0) + 1 } }) - perSecond(state))} в секунду`, en: `+${cash(perSecond({ ...state, up: { ...state.up, [one.id]: (state.up[one.id] ?? 0) + 1 } }) - perSecond(state))} a second`, kk: `секундына +${cash(perSecond({ ...state, up: { ...state.up, [one.id]: (state.up[one.id] ?? 0) + 1 } }) - perSecond(state))}` });
    case "crit": return tx({ ru: `Чаевые ×8 на каждый ${critEvery(state)}-й тап`, en: `A ×8 tip on every ${critEvery(state)}th tap`, kk: `Әр ${critEvery(state)}-тапқа ×8 шайпұл` });
    case "rush": return tx({ ru: `Час пик ×${rushPower(state)} → ×${rushPower(state) + one.value}`, en: `Rush hour ×${rushPower(state)} → ×${rushPower(state) + one.value}`, kk: `Қарбалас ×${rushPower(state)} → ×${rushPower(state) + one.value}` });
    default: return tx({ ru: `Без вас работают ${Math.round(awayMs(state) / 3_600_000)} ч, станет больше на час`, en: `The team works ${Math.round(awayMs(state) / 3_600_000)} h alone, one hour more`, kk: `Сізсіз ${Math.round(awayMs(state) / 3_600_000)} сағат, тағы бір сағат қосылады` });
  }
}

function Good({ id, open, name, note, level, full, cost, cash, text, from, onBuy }: { id: string; open: boolean; name: string; note: string; level?: number; full: boolean; cost: number; cash: number; text: (n: number) => string; from: string; onBuy: () => void }) {
  const tx = useTx();
  if (!open) return <div className="cr-good" data-closed><span className="cr-pic"><img src={thing(id)} alt="" loading="lazy" /></span><span className="min-w-0 flex-1"><b>{name}</b><small>{tx({ ru: "Откроется: ", en: "Opens at: ", kk: "Ашылады: " })}{from}</small></span><Lock aria-hidden className="size-4 opacity-60" /></div>;
  return <div className="cr-good" data-done={full || undefined}><span className="cr-pic"><img src={thing(id)} alt="" loading="lazy" />{level ? <i>{level}</i> : null}</span><span className="min-w-0 flex-1"><b>{name}</b><small>{note}</small></span>
    {full ? <span className="cr-have"><Check aria-hidden className="size-4" />{level === undefined ? tx({ ru: "Ваше", en: "Yours", kk: "Сіздікі" }) : tx({ ru: "Максимум", en: "Max", kk: "Ең көп" })}</span> : <button type="button" className="press cr-buy" disabled={cash < cost} onClick={onBuy} aria-label={`${name}: ${text(cost)}`}><img src={thing("coin")} alt="" />{text(cost)}</button>}</div>;
}

function Shift({ state, cash, onTake }: { state: Career; cash: (n: number) => string; onTake: () => void }) {
  const tx = useTx();
  const names = [tx({ ru: "Поработать руками", en: "Work with your hands", kk: "Қолмен жұмыс істеу" }), tx({ ru: "Выполнить заказы гостей", en: "Fill guests' orders", kk: "Қонақ тапсырысын орындау" }), tx({ ru: "Купить улучшения или вещи", en: "Buy upgrades or things", kk: "Жақсарту не зат сатып алу" })];
  return <div className="grid gap-3">
    <div className="cr-plan"><h3>{tx({ ru: "План смены", en: "Plan of the day", kk: "Ауысым жоспары" })}</h3>
      {DAY_GOALS.map((goal, at) => { const did = Math.min(goal, state.did[at]!); return <div key={goal} className="cr-task"><span data-on={did >= goal || undefined}>{did >= goal ? <Check aria-hidden className="size-3.5" /> : null}</span><p>{names[at]}<small>{did} / {goal}</small></p><div className="cr-bar"><i style={{ transform: `scaleX(${did / goal})` }} /></div></div>; })}
      <button type="button" className="press cr-main" disabled={!dayDone(state) || state.paid} onClick={onTake}>{state.paid ? tx({ ru: "Получено. Новый план завтра", en: "Collected. A new plan tomorrow", kk: "Алынды. Жаңа жоспар ертең" }) : <><img src={thing("coin")} alt="" />{cash(dayPay(state))}<VubleIcon className="size-4" />{DAY_VUB}</>}</button></div>
    <p className="cr-note">{tx({ ru: "Гости оставляют заказы на сцене примерно раз в минуту. Каждый седьмой гость важный и платит вчетверо больше.", en: "Guests leave orders on the scene about once a minute. Every seventh guest is important and pays four times more.", kk: "Қонақтар минут сайын тапсырыс береді. Әр жетінші қонақ маңызды, төрт есе көп төлейді." })}</p>
  </div>;
}

function Top() {
  const tx = useTx();
  const [rows, setRows] = useState<CareerLeader[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let gone = false; careerTop().then((next) => { if (!gone) setRows(next); }, () => { if (!gone) setFailed(true); }); return () => { gone = true; }; }, []);
  if (!rows) return <p className="cr-note" role="status">{failed ? tx({ ru: "Рейтинг не загрузился.", en: "The top did not load.", kk: "Рейтинг жүктелмеді." }) : "…"}</p>;
  if (!rows.length) return <p className="cr-note">{tx({ ru: "Пока никого. Станьте первым.", en: "Nobody yet. Be the first.", kk: "Әзірге ешкім жоқ. Бірінші болыңыз." })}</p>;
  return <ol className="grid gap-1.5">{rows.map((row) => <li key={row.id} className="cr-row" data-me={row.me || undefined}><b>{row.place}</b><PersonFace name={row.name} image={row.image} size={36} userId={row.id} /><span className="min-w-0 flex-1"><b className="block truncate">{row.name}</b><small>{tx(STAGES[row.stage - 1]!.name)}{row.branches ? ` · ${tx({ ru: "город", en: "city", kk: "қала" })} ${row.branches + 1}` : ""}</small></span><span className="cr-face"><img src={careerFace(row.stage)} alt="" loading="lazy" /></span></li>)}</ol>;
}

function Card({ title, room, stage, onClose, children }: { title: string; room?: string; stage?: number; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const old = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); close.current(); }
      if (event.key !== "Tab" || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>("button")], first = all[0], last = all.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); old?.focus?.(); };
  }, []);
  return <div className="cr-veil" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}><div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="cr-card">
    {room && stage ? <div className="cr-shot" style={{ backgroundImage: `url(/career/r-${room}.webp)` }}><img src={careerFace(stage)} alt="" /></div> : null}
    <div className="cr-words"><h3>{title}</h3>{children}</div></div></div>;
}
