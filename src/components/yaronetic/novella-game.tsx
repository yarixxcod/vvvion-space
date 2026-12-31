import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { BookOpen, ChevronLeft, FastForward, Heart, Lock, Menu, RotateCcw, ScrollText, Shirt, Sparkles, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { haptic } from "@/lib/haptic";
import { useCircleNest } from "@/lib/circle-history";
import { useTx } from "@/lib/lang";
import { choose, DRESSES, ENDINGS, EYES, forward, HAIR, LOOK, optionsOf, PAYS, replay, say, start, WINS, type Event, type Look, type Play, type Stat, type Story } from "@/lib/novella/novella";
import { buyNovella, keepNovella, openNovella, type NovellaView } from "@/lib/novella/novella.fn";
import { Actor, bodyOf, faceOf, LIGHT, picture, Sounds } from "@/lib/novella/stage";
import { VubleIcon } from "./vuble-coin";
import "./novella.css";

type Words = { ru: string; en: string; kk: string };
const NAMES: Record<string, Words> = { alisa: { ru: "Алиса", en: "Alisa", kk: "Алиса" }, dmitry: { ru: "Дмитрий", en: "Dmitry", kk: "Дмитрий" }, kirill: { ru: "Кирилл", en: "Kirill", kk: "Кирилл" }, elena: { ru: "Елена", en: "Elena", kk: "Елена" }, viktor: { ru: "Виктор Резник", en: "Viktor Reznik", kk: "Виктор Резник" }, anna: { ru: "Анна", en: "Anna", kk: "Анна" }, sasha: { ru: "Саша", en: "Sasha", kk: "Саша" } };
const STATS: Record<Stat, Words> = { trust: { ru: "Доверие", en: "Trust", kk: "Сенім" }, passion: { ru: "Страсть", en: "Passion", kk: "Құмарлық" }, style: { ru: "Характер", en: "Character", kk: "Мінез" }, truth: { ru: "Тайна", en: "Mystery", kk: "Құпия" }, kirill: { ru: "Кирилл", en: "Kirill", kk: "Кирилл" } };
const DRESS: Record<string, Words> = { trench: { ru: "Плащ и водолазка", en: "Trench coat", kk: "Плащ" }, emerald: { ru: "Изумрудный шёлк", en: "Emerald silk", kk: "Изумруд жібек" }, velvet: { ru: "Чёрный бархат и жемчуг", en: "Black velvet and pearls", kk: "Қара барқыт пен меруерт" }, lace: { ru: "Вишнёвое кружево", en: "Cherry lace", kk: "Шие түсті шілтер" } };
const HAIRS: Record<string, [Words, string]> = { chestnut: [{ ru: "Каштановые", en: "Chestnut", kk: "Қызыл қоңыр" }, "#6b4332"], black: [{ ru: "Чёрные", en: "Black", kk: "Қара" }, "#23232c"], copper: [{ ru: "Медные", en: "Copper", kk: "Мыс түсті" }, "#b0471f"], blonde: [{ ru: "Светлые", en: "Blonde", kk: "Ақшыл" }, "#c5a27e"] };
const EYE: Record<string, [Words, string]> = { green: [{ ru: "Зелёные", en: "Green", kk: "Жасыл" }, "#7f8f4b"], blue: [{ ru: "Голубые", en: "Blue", kk: "Көк" }, "#5b9bd0"], brown: [{ ru: "Карие", en: "Brown", kk: "Қой көз" }, "#6e4526"] };
const ENDING: Record<string, [Words, Words]> = {
  two: [{ ru: "Белая ночь на двоих", en: "A white night for two", kk: "Екеуге арналған ақ түн" }, { ru: "Довериться Дмитрию в последний момент", en: "Trust Dmitry at the last moment", kk: "Соңғы сәтте Дмитрийге сену" }],
  frame: [{ ru: "Кадр на первую полосу", en: "A front page shot", kk: "Бірінші беттегі кадр" }, { ru: "Позвать на помощь камеру Кирилла", en: "Call for Kirill's camera", kk: "Кириллдің камерасын шақыру" }],
  house: [{ ru: "Хозяйка дома", en: "The lady of the house", kk: "Үйдің иесі" }, { ru: "Найти признание и прочесть его вслух", en: "Find the confession and read it out", kk: "Мойындауды тауып, дауыстап оқу" }],
  key: [{ ru: "Копия и оригинал", en: "The copy and the original", kk: "Көшірме мен түпнұсқа" }, { ru: "Иногда отступить не значит проиграть", en: "To step back is not always to lose", kk: "Шегіну әрдайым жеңілу емес" }],
};
const WIN: Record<string, [Words, Words]> = {
  boat: [{ ru: "Спасённый кораблик", en: "The rescued boat", kk: "Құтқарылған қайық" }, { ru: "Помочь мальчику на набережной", en: "Help the boy on the embankment", kk: "Жағалаудағы балаға көмектесу" }],
  night: [{ ru: "Ни одной прямой линии", en: "Not one straight line", kk: "Бірде-бір түзу сызықсыз" }, { ru: "Провести ночь с Дмитрием", en: "Spend the night with Dmitry", kk: "Түнді Дмитриймен өткізу" }],
  frame: [{ ru: "Достоевский отвернулся", en: "Dostoevsky looked away", kk: "Достоевский теріс айналды" }, { ru: "Снять с Кирилла камеру", en: "Take the camera off Kirill", kk: "Кириллдің камерасын шешу" }],
  alone: [{ ru: "Одна со свечой", en: "Alone with a candle", kk: "Шаммен жалғыз" }, { ru: "Найти ступень без чужой помощи", en: "Find the step without help", kk: "Баспалдақты көмексіз табу" }],
};
const DAY: [number, number, number] = [255, 255, 255];
const SPEED = 27, OPTIONS = "vv:novella";
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
type Settings = { sound: boolean; auto: boolean; timers: boolean };
const readSettings = (): Settings => { try { return { sound: true, auto: false, timers: true, ...(JSON.parse(localStorage.getItem(OPTIONS) || "{}") as Partial<Settings>) }; } catch { return { sound: true, auto: false, timers: true }; } };

/** One person on the stage. */
function Person({ who, play, look, mood, talking, place }: { who: string; play: Pick<Play, "wear" | "bodies" | "bg">; look: Look; mood: string; talking: boolean; place: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), actor = useRef<Actor | null>(null);
  useEffect(() => { actor.current = new Actor(canvas.current!, calm()); return () => { actor.current?.leave(); actor.current = null; }; }, []);
  const body = bodyOf(who, play.wear, look, play.bodies), face = faceOf(who, play.bodies), light = LIGHT[play.bg] ?? DAY;
  useEffect(() => { void actor.current?.show(body, face, mood, look.eyes, light); }, [body, face, mood, look.eyes, light]);
  useEffect(() => { actor.current?.talk(talking); }, [talking]);
  // The body answers the feeling: a start, a shiver of anger, a step closer.
  useEffect(() => {
    if (calm() || !box.current) return;
    const moves: Record<string, [Keyframe[], number]> = {
      surprise: [[{ transform: "none" }, { transform: "translateY(-2.2%) scale(1.015)" }, { transform: "none" }], 420],
      angry: [[{ transform: "none" }, { transform: "translateX(-1.1%)" }, { transform: "translateX(1.1%)" }, { transform: "translateX(-.6%)" }, { transform: "none" }], 380],
      sad: [[{ transform: "none" }, { transform: "translateY(1.6%) rotate(-.7deg)" }, { transform: "translateY(.6%)" }], 1_100],
      smile: [[{ transform: "none" }, { transform: "translateY(-.8%) rotate(.7deg)" }, { transform: "none" }], 620],
      blush: [[{ transform: "none" }, { transform: "translateY(.7%) rotate(1.1deg)" }, { transform: "none" }], 1_000],
      passion: [[{ transform: "scale(1)" }, { transform: "scale(1.045)" }], 1_300], tender: [[{ transform: "scale(1)" }, { transform: "scale(1.025)" }], 1_200],
    };
    const one = moves[mood];
    if (one) box.current.animate(one[0], { duration: one[1], easing: "ease-in-out", fill: mood === "passion" || mood === "tender" ? "forwards" : "none" });
  }, [mood, body]);
  return <div className="nv-person" data-place={place} data-body={face === "bare" ? "bare" : undefined}><div className="nv-step"><div ref={box} className="nv-lean"><canvas ref={canvas} aria-hidden /></div></div></div>;
}

/** Drops on the glass of the screen: drawn only while it rains outside. */
function Rain({ heavy }: { heavy: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const box = canvas.current!, pen = box.getContext("2d");
    if (!pen || calm()) return;
    const fit = () => { box.width = box.clientWidth; box.height = box.clientHeight; };
    fit();
    const drops = Array.from({ length: heavy ? 150 : 80 }, () => ({ x: Math.random(), y: Math.random(), z: .4 + Math.random() * .6 }));
    let id = 0, last = performance.now();
    const go = (now: number) => {
      const dt = Math.min(50, now - last); last = now;
      pen.clearRect(0, 0, box.width, box.height); pen.strokeStyle = "#cfdcff"; pen.lineWidth = 1;
      for (const one of drops) { one.y += dt * one.z * (heavy ? .0021 : .0014); one.x -= dt * one.z * .00016; if (one.y > 1) { one.y = -.05; one.x = Math.random() * 1.1; } pen.globalAlpha = one.z * .3; pen.beginPath(); pen.moveTo(one.x * box.width, one.y * box.height); pen.lineTo(one.x * box.width - 3 * one.z, one.y * box.height + 26 * one.z); pen.stroke(); }
      id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    window.addEventListener("resize", fit);
    return () => { cancelAnimationFrame(id); window.removeEventListener("resize", fit); };
  }, [heavy]);
  return <canvas ref={canvas} className="nv-rain" aria-hidden />;
}

const Price = ({ sum }: { sum: number }) => <span className="nv-price"><VubleIcon className="size-4" />{sum}</span>;

export function NovellaGame({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const [story, setStory] = useState<Story | null>(null);
  const [view, setView] = useState<NovellaView | null>(null);
  const [trouble, setTrouble] = useState("");
  const [screen, setScreen] = useState<"title" | "adult" | "look" | "play">("title");
  const [panel, setPanel] = useState<"" | "menu" | "chapters" | "prizes" | "log" | "look">("");
  const [play, setPlay] = useState<Play | null>(null);
  const [look, setLook] = useState<Look>(LOOK);
  const [settings, setSettings] = useState<Settings>({ sound: true, auto: false, timers: true });
  const [shown, setShown] = useState(0);
  const [sure, setSure] = useState("");
  const [busy, setBusy] = useState("");
  const [flash, setFlash] = useState(0);
  const [walk, setWalk] = useState(0);
  const [notes, setNotes] = useState<{ id: number; text: string; gold?: boolean }[]>([]);
  const [log, setLog] = useState<{ who?: string; text: string }[]>([]);
  const [earned, setEarned] = useState(0);
  const sounds = useRef<Sounds>(new Sounds());
  const count = useRef(0);
  /** A touch shows the whole phrase at once. */
  const whole = useRef(false);
  const live = useRef<{ play: Play | null; view: NovellaView | null; dirty: boolean }>({ play: null, view: null, dirty: false });
  live.current.play = play; live.current.view = view;

  const load = useCallback(async () => {
    setTrouble("");
    try {
      const [text, open] = await Promise.all([import("@/lib/novella/story-1.json"), openNovella()]);
      setStory(text.default as unknown as Story); setView(open); setLook(open.look);
    } catch (error) { setTrouble(error instanceof Error ? error.message : "offline"); }
  }, []);
  useEffect(() => { const saved = readSettings(); setSettings(saved); sounds.current.on = saved.sound; void load(); const live = sounds.current; const seen = () => live.pause(document.hidden); document.addEventListener("visibilitychange", seen); return () => { document.removeEventListener("visibilitychange", seen); live.close(); }; }, [load]);
  const change = (next: Partial<Settings>) => setSettings((old) => { const all = { ...old, ...next }; try { localStorage.setItem(OPTIONS, JSON.stringify(all)); } catch { /* private mode */ } return all; });

  const note = useCallback((text: string, gold = false) => { const id = ++count.current; setNotes((old) => [...old.slice(-2), { id, text, gold }]); window.setTimeout(() => setNotes((old) => old.filter((one) => one.id !== id)), 3_200); }, []);

  // ---------- keeping ----------
  const keep = useCallback(async (now: Play | null, more: { look?: Look; adult?: boolean } = {}) => {
    live.current.dirty = false;
    try {
      const next = await keepNovella({ data: { ...(now ? { picks: now.picks, at: now.at } : {}), ...more } });
      setView(next);
      if (next.vub) { setEarned((old) => old + next.vub); note(tx({ ru: `+${next.vub} вублей на счёт`, en: `+${next.vub} Vubli`, kk: `Шотқа +${next.vub} вубль` }), true); void sounds.current.once("s-coin"); }
      return next;
    } catch (error) { live.current.dirty = true; if (!navigator.onLine) return null; toast.error(error instanceof Error ? error.message : "offline"); return null; }
  }, [note, tx]);
  useEffect(() => {
    // The place in the book is kept from time to time and when the page is left.
    const every = window.setInterval(() => { if (live.current.dirty && live.current.play) void keep(live.current.play); }, 12_000);
    const seen = () => { if (document.hidden && live.current.dirty && live.current.play) void keep(live.current.play); };
    document.addEventListener("visibilitychange", seen);
    return () => { window.clearInterval(every); document.removeEventListener("visibilitychange", seen); if (live.current.dirty && live.current.play) void keep(live.current.play); };
  }, [keep]);

  // ---------- the course of the story ----------
  const happen = useCallback((events: Event[]) => {
    for (const one of events) {
      if (one.sfx === "flash") setFlash((n) => n + 1);
      else if (one.sfx) { void sounds.current.once(one.sfx, one.sfx === "s-thunder" ? .85 : .65); if (one.sfx === "s-thunder") setFlash((n) => n + 1); if (["s-knock", "s-heart", "s-phone", "s-thunder"].includes(one.sfx)) haptic(one.sfx === "s-heart" ? "medium" : "heavy"); }
      if (one.walk) { setWalk((n) => n + 1); void sounds.current.once("s-steps", .4); }
      if (one.come) void sounds.current.once("s-steps", .3);
      if (one.stat) { note(one.clue ? tx({ ru: "Новая улика", en: "A new clue", kk: "Жаңа айғақ" }) : `${tx(STATS[one.stat])} ${one.n! > 0 ? "+" : "−"}${Math.abs(one.n!)}`); void sounds.current.once("s-stat", .4); }
      if (one.win) { note(tx(WIN[one.win]![0]), true); void sounds.current.once("s-win"); haptic("success"); }
      if (one.ending) void sounds.current.once("s-win");
    }
  }, [note, tx]);
  const enter = useCallback((next: Play, events: Event[] = []) => {
    setPlay(next); setShown(0); setSure(""); happen(events);
    const step = story!.steps[next.at]!;
    if (step.k === "say" || step.k === "think") {
      setLog((old) => [...old.slice(-119), { who: step.k === "say" ? step.w : "alisa", text: step.t }]);
      if (step.k === "say" && step.v) void sounds.current.once(`v-${step.w === "sasha" ? "c" : ["alisa", "elena", "anna"].includes(step.w!) ? "f" : "m"}-${step.v}`, .6);
    }
    live.current.dirty = true;
  }, [happen, story]);
  const step = play && story ? story.steps[play.at]! : null;
  const text = step && (step.k === "say" || step.k === "think") ? say(step.t, look) : "";
  const typed = shown >= text.length;

  // Pictures of the next few steps come before they are asked for.
  useEffect(() => {
    if (!play || !story) return;
    for (const one of story.steps.slice(play.at, play.at + 14)) {
      if (one.k === "bg") void picture(`bg-${one.id}`).catch(() => undefined);
      if (one.k === "say" && one.w) { void picture(bodyOf(one.w, play.wear, look, play.bodies)).catch(() => undefined); void picture(`face-${faceOf(one.w, play.bodies)}`).catch(() => undefined); }
      if (one.k === "body" && one.w !== "alisa") void picture(`${one.w}-${one.id}`).catch(() => undefined);
    }
  }, [play, story, look]);
  // The words appear one after another, with the voice of the one who speaks.
  useEffect(() => {
    if (screen !== "play" || !text) return;
    if (calm()) { setShown(text.length); return; }
    let at = 0;
    whole.current = false;
    const speaker = step?.k === "say" ? step.w : undefined;
    const id = window.setInterval(() => { if (whole.current) { window.clearInterval(id); return; } at += 1; setShown(at); if (speaker && at % 4 === 0 && /\p{L}/u.test(text[at] ?? "")) sounds.current.murmur(speaker); if (at >= text.length) window.clearInterval(id); }, SPEED);
    return () => window.clearInterval(id);
  }, [text, screen, step, play?.at]);
  useEffect(() => {
    if (screen !== "play" || !play) return;
    void sounds.current.circle("m", play.m); void sounds.current.circle("a", play.a);
  }, [play, screen]);

  const next = useCallback(() => {
    if (!play || !story || panel) return;
    if (!typed) { whole.current = true; setShown(text.length); return; }
    const made = forward(story, play);
    if (made) { enter(made.play, made.events); if (made.play.done || made.play.chapter !== play.chapter) void keep(made.play); }
  }, [play, story, panel, typed, text.length, enter, keep]);
  useEffect(() => {
    if (!settings.auto || screen !== "play" || panel || !typed || !step || !(step.k === "say" || step.k === "think" || step.k === "chapter")) return;
    const id = window.setTimeout(next, step.k === "chapter" ? 2_600 : 1_100 + text.length * 28);
    return () => window.clearTimeout(id);
  }, [settings.auto, screen, panel, typed, step, text.length, next]);

  const take = useCallback(async (id: string, cost: number, item: string) => {
    if (!play || !story || busy) return;
    let owned = view?.owned ?? [];
    if (cost && !owned.includes(item)) {
      if (sure !== item) { setSure(item); haptic("light"); return; }
      setBusy(item);
      try { const bought = await buyNovella({ data: { id: item } }); setView(bought); owned = bought.owned; void sounds.current.once("s-coin"); haptic("success"); }
      catch (error) { toast.error(error instanceof Error ? error.message : "offline"); return; }
      finally { setBusy(""); setSure(""); }
    }
    const step = story.steps[play.at]!;
    const made = choose(story, play, id, owned);
    if (!made) return;
    haptic("selection"); void sounds.current.once(step.k === "wear" ? "s-silk" : "s-tap", .6);
    const hint = step.k === "ask" ? step.o.find((one) => one.id === id)?.hint : "";
    enter(made.play, made.events);
    if (hint) note(hint);
    void keep(made.play);
  }, [play, story, busy, view, sure, enter, note, keep]);

  // A choice against the clock: silence is an answer too.
  const [clock, setClock] = useState(0);
  const seconds = step?.k === "ask" && step.sec && settings.timers && !panel ? step.sec : 0;
  const late = useRef<() => void>(() => undefined);
  late.current = () => { if (play && story) { const rest = optionsOf(story, play).filter((one) => !one.closed && !one.cost); const last = rest.at(-1); if (last) void take(last.id, 0, ""); } };
  useEffect(() => {
    if (!seconds) { setClock(0); return; }
    const from = Date.now();
    setClock(1);
    const id = window.setInterval(() => { const left = 1 - (Date.now() - from) / (seconds * 1_000); setClock(Math.max(0, left)); if (left <= 0) { window.clearInterval(id); late.current(); } }, 100);
    return () => window.clearInterval(id);
  }, [seconds, play?.at]);

  // ---------- ways in ----------
  const go = (from: Play | null) => {
    sounds.current.wake();
    if (!story) return;
    setLog([]); setEarned(0); setPanel("");
    if (from) enter(from); else { const fresh = start(story); enter(fresh.play, fresh.events); void keep(fresh.play); }
    setScreen("play");
  };
  const saved = useMemo(() => (story && view?.save ? replay(story, view.save.picks, view.owned, view.save.at) : null), [story, view]);
  const begun = Boolean(saved && (saved.at > 0 || saved.picks.length));
  const beginNew = () => { sounds.current.wake(); setScreen(view?.adult ? "look" : "adult"); };
  const toChapter = (n: number) => {
    const road = play ?? saved;
    if (!story || !road || !view) return;
    const at = story.steps.findIndex((one) => one.k === "chapter" && one.n === n), mark = road.marks[n];
    if (at < 0 || mark === undefined) return;
    const there = replay(story, road.picks.slice(0, mark), view.owned, at);
    if (there) { go(there); void keep(there); }
  };
  const leave = useCallback(() => { if (live.current.dirty && live.current.play) void keep(live.current.play); setPanel(""); setPlay(null); setScreen("title"); void sounds.current.circle("m", "m-rain"); void sounds.current.circle("a", ""); }, [keep]);
  useCircleNest(screen !== "title", leave);
  useCircleNest(panel !== "", useCallback(() => setPanel(""), []));
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (screen !== "play" || event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement) return; if (event.key === " " || event.key === "Enter" || event.key === "ArrowRight") { event.preventDefault(); next(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [screen, next]);

  const speaker = step?.k === "say" ? step.w ?? "" : step?.k === "think" ? "alisa" : "";
  const people: { who: string; place: string; mood: string }[] = !play ? [] : play.duo ? [{ who: "alisa", place: "left", mood: speaker === "alisa" ? play.mood : "passion" }, { who: play.duo, place: "right", mood: speaker === play.duo ? play.mood : play.duo === "dmitry" || play.duo === "kirill" ? "passion" : "calm" }]
    : step?.k === "wear" ? [{ who: "alisa", place: "one", mood: "smile" }] : play.who ? [{ who: play.who, place: play.who === "alisa" ? "one-left" : "one-right", mood: play.mood }] : [];
  const name = (who: string) => (who === "alisa" ? look.name : tx(NAMES[who] ?? { ru: who, en: who, kk: who }));
  const [trying, setTrying] = useState("trench");
  useEffect(() => { if (step?.k === "wear" && play) setTrying(step.items.includes(play.wear) ? play.wear : step.items[0]!); }, [step, play]);

  if (!story || !view) return (
    <div className="nv-game nv-wait"><button type="button" className="nv-round nv-out" aria-label={tx({ ru: "Назад к играм", en: "Back to games", kk: "Ойындарға оралу" })} onClick={onBack}><ChevronLeft /></button>
      {trouble ? <div role="alert"><p>{trouble === "offline" ? tx({ ru: "Нет связи. Проверьте интернет.", en: "No connection.", kk: "Байланыс жоқ." }) : trouble}</p><button type="button" className="nv-main" onClick={() => void load()}>{tx({ ru: "Попробовать ещё раз", en: "Try again", kk: "Қайталау" })}</button></div> : <p role="status">{tx({ ru: "Зажигаем фонари…", en: "Lighting the lamps…", kk: "Шамдарды жағудамыз…" })}</p>}</div>
  );

  const background = (screen === "play" && play?.bg) || "canal";
  const head = (
    <header className="nv-head">
      <button type="button" className="nv-round" aria-label={screen === "title" ? tx({ ru: "Назад к играм", en: "Back to games", kk: "Ойындарға оралу" }) : tx({ ru: "На обложку", en: "To the cover", kk: "Мұқабаға" })} onClick={screen === "title" ? onBack : leave}><ChevronLeft /></button>
      <span className="nv-purse" aria-label={tx({ ru: `На счету ${view.balance} вублей`, en: `${view.balance} Vubli`, kk: `Шотта ${view.balance} вубль` })}><VubleIcon className="size-5" />{view.balance}</span>
      <span className="nv-tools">
        <button type="button" className="nv-round" aria-pressed={settings.sound} aria-label={tx({ ru: "Звук", en: "Sound", kk: "Дыбыс" })} onClick={() => { sounds.current.wake(); sounds.current.toggle(!settings.sound); change({ sound: !settings.sound }); }}>{settings.sound ? <Volume2 /> : <VolumeX />}</button>
        {screen === "play" ? <button type="button" className="nv-round" aria-label={tx({ ru: "Меню истории", en: "Story menu", kk: "Оқиға мәзірі" })} onClick={() => setPanel("menu")}><Menu /></button> : null}
      </span>
    </header>
  );
  const lookForm = (
    <div className="nv-form">
      <label>{tx({ ru: "Имя героини", en: "Her name", kk: "Кейіпкердің аты" })}<input className="field" maxLength={16} value={look.name} onChange={(event) => setLook({ ...look, name: event.target.value })} onBlur={() => { if (!look.name.trim()) setLook({ ...look, name: LOOK.name }); }} /></label>
      {([["hair", HAIR, HAIRS, { ru: "Волосы", en: "Hair", kk: "Шашы" }], ["eyes", EYES, EYE, { ru: "Глаза", en: "Eyes", kk: "Көзі" }]] as const).map(([key, all, words, title]) => <fieldset key={key}><legend>{tx(title)}</legend><div className="nv-swatches">{all.map((id) => <button key={id} type="button" aria-pressed={look[key] === id} onClick={() => { setLook({ ...look, [key]: id } as Look); void sounds.current.once("s-tap", .4); }}><i style={{ background: words[id]![1] }} /><span>{tx(words[id]![0])}</span></button>)}</div></fieldset>)}
    </div>
  );

  return (
    <div className="nv-game" data-screen={screen} data-wear={(screen === "play" && step?.k === "wear") || undefined} data-bg={background} style={{ "--nv-bg": `url(/novella/bg-${background}.webp)` } as CSSProperties}>
      <div className="nv-around" aria-hidden />
      <div className="nv-stage">
        <div key={`${background}-${walk}`} className="nv-place" data-walk={(screen === "play" && walk > 0 && story.steps.slice(Math.max(0, (play?.at ?? 0) - 6), (play?.at ?? 0) + 1).some((one) => one.k === "bg" && one.walk)) || undefined} aria-hidden />
        {(screen === "play" ? play?.a : "a-rain") && ["canal", "courtyard", "balcony", "roof", "dawn"].includes(background) && !(screen === "play" && !play?.a) ? <Rain heavy={play?.a === "a-storm"} /> : null}
        {screen === "look" || screen === "title" ? <div className="nv-cast" data-screen={screen}><Person who="alisa" play={{ wear: screen === "title" ? "velvet" : "trench", bodies: {}, bg: "canal" }} look={look} mood={screen === "title" ? "passion" : "smile"} talking={false} place={screen === "title" ? "left" : "one"} />{screen === "title" ? <Person who="dmitry" play={{ wear: "trench", bodies: { dmitry: "shirt" }, bg: "canal" }} look={look} mood="passion" talking={false} place="right" /> : null}</div> : null}
        {screen === "play" && play ? <div className="nv-cast" data-duo={play.duo ? "" : undefined}>{people.map((one) => <Person key={one.who} who={one.who} play={step?.k === "wear" ? { ...play, wear: trying } : play} look={look} mood={one.mood} talking={!typed && speaker === one.who && step?.k === "say"} place={one.place} />)}</div> : null}
        <div className="nv-shade" data-hot={(play?.duo && screen === "play") || undefined} aria-hidden />
        {flash ? <div key={flash} className="nv-flash" aria-hidden /> : null}

        {screen === "play" && play && step ? <>
          {step.k === "chapter" ? <button type="button" className="nv-chapter" onClick={next}><small>{step.name}</small><b>{step.title}</b><span>{tx({ ru: "Нажмите, чтобы продолжить", en: "Tap to go on", kk: "Жалғастыру үшін басыңыз" })}</span></button> : null}
          {step.k === "say" || step.k === "think" ? <button type="button" className="nv-tap" aria-label={tx({ ru: "Дальше", en: "Next", kk: "Әрі қарай" })} onClick={next} /> : null}
          {text ? <div className="nv-box" data-kind={step.k === "think" ? "think" : speaker ? "say" : "tell"} data-side={speaker === "alisa" ? "left" : "right"}>
            {speaker ? <b className="nv-name">{name(speaker)}{step.k === "think" ? <i>{tx({ ru: "мысли", en: "thinking", kk: "ойы" })}</i> : null}</b> : null}
            <p aria-live="polite" aria-label={text}><span aria-hidden>{text.slice(0, shown)}</span><span aria-hidden className="nv-rest">{text.slice(shown)}</span></p>
            {typed ? <i className="nv-more" aria-hidden /> : null}
          </div> : null}
          {step.k === "ask" ? <div className="nv-ask">
            <p>{say(step.q, look)}</p>
            {seconds ? <span className="nv-clock" aria-hidden><i style={{ transform: `scaleX(${clock})` }} /></span> : null}
            {optionsOf(story, play).map((one) => { const mine = Boolean(one.cost && view.owned.includes(one.id)); return <button key={one.id} type="button" data-paid={one.cost && !mine ? "" : undefined} data-sure={sure === one.id || undefined} disabled={one.closed || Boolean(busy)} onClick={() => void take(one.id, one.cost ?? 0, one.id)}>
              <span>{one.closed ? tx({ ru: "Для этого нужно было другое прошлое", en: "This needs another past", kk: "Бұл үшін өткен басқаша болуы керек еді" }) : say(one.t, look)}{sure === one.id ? <small>{tx({ ru: `Нажмите ещё раз: спишется ${one.cost} вублей, выбор останется вашим навсегда`, en: `Tap again to pay ${one.cost} Vubli; it stays yours`, kk: `Тағы басыңыз: ${one.cost} вубль алынады, таңдау сізде қалады` })}</small> : null}</span>
              {one.closed ? <Lock className="size-4" /> : one.cost ? (mine ? <span className="nv-mine">{tx({ ru: "ваш", en: "yours", kk: "сіздікі" })}</span> : <Price sum={one.cost} />) : null}
            </button>; })}
          </div> : null}
          {step.k === "wear" ? <div className="nv-wear">
            <p>{step.id === "night" ? tx({ ru: "Что надеть этой ночью?", en: "What to wear tonight?", kk: "Бүгін түнде не киесіз?" }) : tx({ ru: "В чём войти к врагу?", en: "What to wear to the enemy?", kk: "Жауға не киіп барасыз?" })}</p>
            <div className="nv-hangers">{step.items.map((id) => <button key={id} type="button" aria-pressed={trying === id} onClick={() => { setTrying(id); setSure(""); void sounds.current.once("s-silk", .4); }}><img src={`/novella/alisa-${id}-${look.hair}.webp`} alt="" loading="lazy" /><span>{tx(DRESS[id]!)}</span>{DRESSES[id]!.cost ? (view.owned.includes(`wear-${id}`) ? <span className="nv-mine">{tx({ ru: "ваш", en: "yours", kk: "сіздікі" })}</span> : <Price sum={DRESSES[id]!.cost} />) : null}</button>)}</div>
            <button type="button" className="nv-main" disabled={Boolean(busy)} onClick={() => void take(trying, DRESSES[trying]!.cost, `wear-${trying}`)}>{!DRESSES[trying]!.cost || view.owned.includes(`wear-${trying}`) ? tx({ ru: "Надеть", en: "Put on", kk: "Кию" }) : sure === `wear-${trying}` ? tx({ ru: `Точно купить за ${DRESSES[trying]!.cost}?`, en: `Pay ${DRESSES[trying]!.cost}, sure?`, kk: `${DRESSES[trying]!.cost} вубльге сатып аласыз ба?` }) : tx({ ru: `Купить за ${DRESSES[trying]!.cost} вублей`, en: `Buy for ${DRESSES[trying]!.cost} Vubli`, kk: `${DRESSES[trying]!.cost} вубльге алу` })}</button>
          </div> : null}
          {step.k === "finish" ? <div className="nv-final">
            <small>{tx({ ru: "Конец первой истории", en: "The end of the first story", kk: "Бірінші оқиғаның соңы" })}</small>
            <h2>{tx((ENDING[play.ending] ?? ENDING.key!)[0])}</h2>
            <dl>{(Object.keys(STATS) as Stat[]).map((id) => <div key={id}><dt>{tx(STATS[id])}</dt><dd><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, play.stats[id]) / 14)})` }} /><b>{play.stats[id]}</b></dd></div>)}</dl>
            {earned ? <p className="nv-earned"><VubleIcon className="size-5" />{tx({ ru: `Заработано за этот проход: ${earned}`, en: `Earned this time: ${earned}`, kk: `Осы жолы табылды: ${earned}` })}</p> : null}
            <p>{tx({ ru: `Концовок открыто: ${view.endings.length} из ${ENDINGS.length}. Вернитесь к любой главе и поступите иначе. Купленное остаётся вашим.`, en: `Endings found: ${view.endings.length} of ${ENDINGS.length}. Go back to any chapter and choose otherwise. What you bought stays yours.`, kk: `Ашылған соңы: ${view.endings.length} / ${ENDINGS.length}. Кез келген тарауға оралып, басқаша таңдаңыз.` })}</p>
            <button type="button" className="nv-main" onClick={() => setPanel("chapters")}><BookOpen />{tx({ ru: "Выбрать главу", en: "Choose a chapter", kk: "Тарау таңдау" })}</button>
            <button type="button" className="nv-quiet" onClick={() => setPanel("prizes")}><Trophy />{tx({ ru: "Концовки и награды", en: "Endings and prizes", kk: "Соңдары мен сыйлықтар" })}</button>
          </div> : null}
        </> : null}

        {screen === "title" ? <div className="nv-title">
          <h1>{tx({ ru: "Белая ночь", en: "White Night", kk: "Ақ түн" })}</h1>
          <p>{tx({ ru: "Дом на Мойке, украденная картина и двое мужчин, одному из которых нельзя верить. 18+, около получаса, четыре концовки.", en: "A house on the Moika, a stolen painting and two men, one of whom should not be trusted. 18+, about half an hour, four endings. The story is in Russian.", kk: "Мойкадағы үй, ұрланған сурет және екі ер адам. 18+, жарты сағаттай, төрт түрлі соңы бар. Оқиға орыс тілінде." })}</p>
          {begun ? <button type="button" className="nv-main" onClick={() => go(saved)}>{saved!.done ? tx({ ru: "Открыть финал", en: "Open the ending", kk: "Соңын ашу" }) : tx({ ru: "Продолжить", en: "Continue", kk: "Жалғастыру" })}</button> : <button type="button" className="nv-main" onClick={beginNew}>{tx({ ru: "Начать", en: "Begin", kk: "Бастау" })}</button>}
          <div className="nv-pair">{begun ? <button type="button" className="nv-quiet" onClick={() => setPanel("chapters")}><BookOpen />{tx({ ru: "Главы", en: "Chapters", kk: "Тараулар" })}</button> : null}<button type="button" className="nv-quiet" onClick={() => setPanel("prizes")}><Trophy />{tx({ ru: "Награды", en: "Prizes", kk: "Сыйлықтар" })}</button></div>
        </div> : null}
        {screen === "adult" ? <div className="nv-sheet nv-solo" role="dialog" aria-label="18+"><h2>18+</h2><p>{tx({ ru: "Это романтическая история для взрослых: в ней есть чувственные сцены и угрозы. Продолжая, вы подтверждаете, что вам исполнилось 18 лет.", en: "This is a romance for adults with sensual scenes and threats. By going on you confirm that you are 18 or older.", kk: "Бұл ересектерге арналған романтикалық оқиға. Жалғастыру арқылы 18 жасқа толғаныңызды растайсыз." })}</p><button type="button" className="nv-main" onClick={() => void keep(null, { adult: true }).then((done) => { if (done?.adult) setScreen("look"); })}>{tx({ ru: "Мне есть 18", en: "I am 18 or older", kk: "18-ге толдым" })}</button><button type="button" className="nv-quiet" onClick={() => setScreen("title")}>{tx({ ru: "Назад", en: "Back", kk: "Артқа" })}</button></div> : null}
        {screen === "look" ? <div className="nv-sheet"><h2>{tx({ ru: "Кто вернётся в Петербург?", en: "Who comes back to Petersburg?", kk: "Петербургке кім оралады?" })}</h2>{lookForm}<button type="button" className="nv-main" onClick={() => { void keep(null, { look }); go(null); }}><Sparkles />{tx({ ru: "Войти в историю", en: "Enter the story", kk: "Оқиғаға кіру" })}</button></div> : null}
        {head}
        <div className="nv-notes" role="status">{notes.map((one) => <span key={one.id} data-gold={one.gold || undefined}>{one.text}</span>)}</div>
        {panel ? <div className="nv-panel" role="dialog" aria-modal="true" aria-label={tx({ ru: "Меню истории", en: "Story menu", kk: "Оқиға мәзірі" })}>
          <button type="button" className="nv-round nv-close" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={() => { if (panel === "look") void keep(null, { look }); setPanel(""); }}><X /></button>
          {panel === "menu" ? <><h2>{tx({ ru: "Белая ночь", en: "White Night", kk: "Ақ түн" })}</h2>
            <button type="button" className="nv-row" onClick={() => setPanel("chapters")}><BookOpen />{tx({ ru: "Главы", en: "Chapters", kk: "Тараулар" })}</button>
            <button type="button" className="nv-row" onClick={() => setPanel("look")}><Shirt />{tx({ ru: "Имя и внешность", en: "Name and looks", kk: "Аты мен келбеті" })}</button>
            <button type="button" className="nv-row" onClick={() => setPanel("log")}><ScrollText />{tx({ ru: "Что было сказано", en: "What was said", kk: "Не айтылды" })}</button>
            <button type="button" className="nv-row" onClick={() => setPanel("prizes")}><Trophy />{tx({ ru: "Концовки и награды", en: "Endings and prizes", kk: "Соңдары мен сыйлықтар" })}</button>
            <button type="button" className="nv-row" role="switch" aria-checked={settings.auto} onClick={() => change({ auto: !settings.auto })}><FastForward />{tx({ ru: "Листать само", en: "Turn pages by itself", kk: "Өзі парақтасын" })}<em>{settings.auto ? tx({ ru: "вкл", en: "on", kk: "қосулы" }) : tx({ ru: "выкл", en: "off", kk: "өшірулі" })}</em></button>
            <button type="button" className="nv-row" role="switch" aria-checked={settings.timers} onClick={() => change({ timers: !settings.timers })}><RotateCcw />{tx({ ru: "Выборы на время", en: "Timed choices", kk: "Уақытқа таңдау" })}<em>{settings.timers ? tx({ ru: "вкл", en: "on", kk: "қосулы" }) : tx({ ru: "выкл", en: "off", kk: "өшірулі" })}</em></button>
            {play ? <dl className="nv-stats">{(Object.keys(STATS) as Stat[]).map((id) => <div key={id}><dt>{id === "passion" ? <Heart className="size-4" /> : null}{tx(STATS[id])}</dt><dd>{play.stats[id]}</dd></div>)}</dl> : null}</> : null}
          {panel === "look" ? <><h2>{tx({ ru: "Имя и внешность", en: "Name and looks", kk: "Аты мен келбеті" })}</h2>{lookForm}</> : null}
          {panel === "log" ? <><h2>{tx({ ru: "Что было сказано", en: "What was said", kk: "Не айтылды" })}</h2><div className="nv-log">{log.length ? log.map((one, at) => <p key={at}>{one.who ? <b>{name(one.who)}</b> : null}{say(one.text, look)}</p>) : <p>{tx({ ru: "Пока ничего.", en: "Nothing yet.", kk: "Әзірге ештеңе жоқ." })}</p>}</div></> : null}
          {panel === "chapters" ? <><h2>{tx({ ru: "Главы", en: "Chapters", kk: "Тараулар" })}</h2><p>{tx({ ru: "Вернуться можно бесплатно. Выборы после этой главы сделаете заново.", en: "Going back is free. The choices after that chapter are made again.", kk: "Оралу тегін. Осы тараудан кейінгі таңдаулар қайта жасалады." })}</p>
            {story.steps.flatMap((one) => (one.k === "chapter" ? [one] : [])).map((one) => { const open = (play ?? saved)?.marks[one.n] !== undefined; return <button key={one.n} type="button" className="nv-row" disabled={!open} onClick={() => toChapter(one.n)}>{open ? <BookOpen /> : <Lock />}<span><small>{one.name}</small>{open ? one.title : "• • •"}</span></button>; })}
            <button type="button" className="nv-quiet" onClick={() => { setPanel(""); setPlay(null); beginNew(); }}><RotateCcw />{tx({ ru: "Начать с самого начала", en: "Start from the very beginning", kk: "Басынан бастау" })}</button></> : null}
          {panel === "prizes" ? <><h2>{tx({ ru: "Концовки и награды", en: "Endings and prizes", kk: "Соңдары мен сыйлықтар" })}</h2><p>{tx({ ru: `Каждая глава приносит ${PAYS.chapter} вублей, первый финал ${PAYS.finish}, все четыре концовки ещё ${PAYS.all}. Награда даётся один раз.`, en: `Each chapter brings ${PAYS.chapter} Vubli, the first ending ${PAYS.finish}, all four endings ${PAYS.all} more. Each prize is given once.`, kk: `Әр тарау ${PAYS.chapter} вубль, бірінші финал ${PAYS.finish}, төрт соңы түгел болса тағы ${PAYS.all}. Сыйлық бір рет беріледі.` })}</p>
            {ENDINGS.map((id) => { const open = view.endings.includes(id); return <div key={id} className="nv-row" data-open={open || undefined}><BookOpen /><span>{open ? tx(ENDING[id]![0]) : tx({ ru: "Закрытая концовка", en: "A hidden ending", kk: "Жабық соңы" })}<small>{tx(ENDING[id]![1])}</small></span><Price sum={PAYS.ending} /></div>; })}
            {WINS.map((id) => { const open = view.wins.includes(id); return <div key={id} className="nv-row" data-open={open || undefined}><Trophy /><span>{tx(WIN[id]![0])}<small>{tx(WIN[id]![1])}</small></span><Price sum={PAYS.wins[id]!} /></div>; })}</> : null}
        </div> : null}
      </div>
    </div>
  );
}
