import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { ArenaGame } from "@/components/yaronetic/arena-game";
import { ArenaHall } from "@/components/yaronetic/arena-hall";
import { GAME_TEXT } from "@/components/yaronetic/arena-text";
import { CareerGame } from "@/components/yaronetic/career-game";
import { StallGame } from "@/components/yaronetic/merge-game";
import { NovellaGame } from "@/components/yaronetic/novella-game";
import { LightsGame, MemoryGame } from "@/components/yaronetic/puzzle-games";
import { SpaceQuizGame } from "@/components/yaronetic/space-quiz";
import { careerFace, STAGES } from "@/lib/career/career";
import { useCircleNest } from "@/lib/circle-history";
import { getArena, type ArenaView } from "@/lib/games/arena.fn";
import { STALL } from "@/lib/games/payout";
import { DAY_CAP, PRIZES } from "@/lib/games/rewards";
import type { GameId } from "@/lib/games/game-ids";
import { gamesShown, setGameHidden } from "@/lib/games/hidden.fn";
import { isRunGame, type RunGame } from "@/lib/games/run";
import { useTx } from "@/lib/lang";

const SOUND_KEY = "vvvion.arcade.sound";
const PART_KEY = "vvvion.arcade.part";
type Extra = "stall" | "memory" | "lights" | "trivia";
type CatalogId = RunGame | Extra;
const CATALOG: CatalogId[] = ["stall", "snake", "tiles", "mine", "garden", "blocks", "slide", "memory", "lights", "trivia"];

const EXTRA: Record<Extra, { ru: string; en: string; kk: string }> = {
  stall: { ru: "Прилавок", en: "Stall", kk: "Сөре" },
  memory: { ru: "Созвездия", en: "Constellations", kk: "Шоқжұлдыздар" },
  lights: { ru: "Погаси звёзды", en: "Lights Out", kk: "Жұлдыздарды сөндір" },
  trivia: { ru: "Космоквиз", en: "Space Quiz", kk: "Ғарыш викторинасы" },
};

function useChime() {
  const [sound, setSound] = useState(false);
  const context = useRef<AudioContext | null>(null);
  useEffect(() => {
    try { setSound(localStorage.getItem(SOUND_KEY) !== "0"); } catch { setSound(true); }
    return () => { void context.current?.close().catch(() => undefined); context.current = null; };
  }, []);
  const ring = useCallback(() => {
    try {
      const audio = context.current ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume().catch(() => undefined);
      for (const [i, frequency] of [523, 659, 784].entries()) {
        const tone = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + i * 0.073;
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(0.0001, at);
        volume.gain.linearRampToValueAtTime(0.07, at + 0.016);
        volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.17);
        tone.connect(volume).connect(audio.destination);
        tone.start(at);
        tone.stop(at + 0.18);
      }
    } catch { /* a browser without sound still plays */ }
  }, []);
  const toggle = () => {
    const next = !sound;
    setSound(next);
    if (next) ring();
    try { localStorage.setItem(SOUND_KEY, next ? "1" : "0"); } catch { /* private mode */ }
  };
  return { sound, toggle, chime: useCallback(() => { if (sound) ring(); }, [sound, ring]) };
}

/** A game takes the whole window: no menu, no tabs and no small player over the field. Its own back button leads to the list. */
function GameWindow({ children }: { children: ReactNode }) {
  return createPortal(<div data-vv-cover className="vv-game-window">{children}</div>, document.body);
}

export function Games() {
  const tx = useTx();
  const [open, setOpen] = useState<CatalogId | "daily" | "career" | "novella" | null>(null);
  const [part, setPart] = useState<"big" | "mini">("big");
  useEffect(() => { try { if (localStorage.getItem(PART_KEY) === "mini") setPart("mini"); } catch { /* private mode */ } }, []);
  const show = (next: "big" | "mini") => { setPart(next); try { localStorage.setItem(PART_KEY, next); } catch { /* private mode */ } };
  const [view, setView] = useState<ArenaView | null>(null);
  const [failed, setFailed] = useState(false);
  const { sound, toggle, chime } = useChime();
  const [gate, setGate] = useState<{ hidden: GameId[]; admin: boolean } | null>(null);
  useEffect(() => { gamesShown().then(setGate, () => setGate({ hidden: [], admin: false })); }, []);
  const back = useCallback(() => setOpen(null), []);
  useCircleNest(open !== null, back);
  // The hall is read again after every game, so places and quests are never stale.
  useEffect(() => {
    if (open) return;
    let gone = false;
    const load = () => void getArena().then((next) => { if (!gone) { setView(next); setFailed(false); } }, () => { if (!gone) setFailed(true); });
    load();
    const seen = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; document.removeEventListener("visibilitychange", seen); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: true }));
    return () => { window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false })); };
  }, [open]);

  if (open === "career") return <GameWindow><CareerGame onBack={back} sound={sound} onSound={toggle} /></GameWindow>;
  if (open === "novella") return <GameWindow><NovellaGame onBack={back} /></GameWindow>;
  if (open === "stall") return <GameWindow><StallGame onBack={back} /></GameWindow>;
  if (open === "memory") return <GameWindow><MemoryGame onBack={back} /></GameWindow>;
  if (open === "lights") return <GameWindow><LightsGame onBack={back} /></GameWindow>;
  if (open === "trivia") return <GameWindow><SpaceQuizGame onBack={back} onComplete={chime} /></GameWindow>;
  if (open === "daily" && view) return <GameWindow><ArenaGame key={view.day} game={view.game} daily triesLeft={view.triesLeft} onBack={back} onDone={(result) => setView(result.view)} chime={chime} /></GameWindow>;
  if (isRunGame(open)) return <GameWindow><ArenaGame key={open} game={open} onBack={back} onDone={(result) => setView(result.view)} chime={chime} /></GameWindow>;

  const seen = (id: GameId) => !gate || gate.admin || !gate.hidden.includes(id);
  /** Administrators only: takes a game away from everyone else, on the site and in the app. */
  const hider = (id: GameId) => {
    if (!gate?.admin) return null;
    const away = gate.hidden.includes(id);
    return <button type="button" aria-pressed={away} onClick={() => { setGameHidden({ data: { id, hide: !away } }).then((hidden) => { setGate({ hidden, admin: true }); toast(away ? "Игра снова видна всем" : "Игру теперь видят только администраторы"); }, () => toast.error("Не получилось изменить")); }}
      className={`press mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-medium ${away ? "border-accent text-accent" : "border-line text-muted"}`}>{away ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}{away ? "Скрыта, показать всем" : "Скрыть от людей"}</button>;
  };
  const note = (id: CatalogId) => {
    const cap = isRunGame(id) ? PRIZES[id].cap : id === "stall" ? STALL.cap : 0;
    if (!cap) return tx({ ru: "Тренировка", en: "Practice", kk: "Жаттығу" });
    return tx({ ru: `Сегодня ${view?.perGame[id] ?? 0} из ${cap} вуб`, en: `${view?.perGame[id] ?? 0} of ${cap} Vubli today`, kk: `Бүгін ${view?.perGame[id] ?? 0} / ${cap} вуб` });
  };
  // Everything the games gave in the last day, not only the rounds: a streak and quests are paid apart.
  const parts = view ? ([["career", tx({ ru: "карьера", en: "career", kk: "мансап" })], ["novella", tx({ ru: "Белая ночь", en: "White Night", kk: "Ақ түн" })], ["streak", tx({ ru: "серия", en: "streak", kk: "серия" })], ["quest", tx({ ru: "задания", en: "quests", kk: "тапсырма" })], ["league", tx({ ru: "лига", en: "league", kk: "лига" })]] as const).filter(([id]) => view.perGame[id]) : [];
  const total = view ? Object.values(view.perGame).reduce<number>((sum, value) => sum + (value ?? 0), 0) : 0;
  const got = view && total ? tx({ ru: "За 24 часа получено", en: "Received in 24 hours", kk: "24 сағатта алынды" }) + ` ${total}` + (parts.length ? ` (${parts.map(([id, name]) => `${name} ${view.perGame[id]}`).join(", ")})` : "") : "";
  return (
    <div className="h-full overflow-y-auto px-4 py-4" data-games-catalog>
      <div className="mx-auto max-w-5xl">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-3xl tracking-tight">{tx({ ru: "Игры", en: "Games", kk: "Ойындар" })}</h2>
            <p className="mt-1 text-sm text-muted">{tx({ ru: "Без ставок. Награды — за результат.", en: "No stakes. Prizes are for the result.", kk: "Бәс те, ақылы жүріс те жоқ. Сыйақы нәтиже үшін." })}</p>
          </div>
          <button type="button" aria-pressed={sound} aria-label={tx({ ru: "Звуки игр", en: "Game sounds", kk: "Ойын дыбыстары" })} onClick={toggle} className="press grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-elev">
            {sound ? <Volume2 aria-hidden className="size-5 text-accent" /> : <VolumeX aria-hidden className="size-5 text-muted" />}
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 rounded-2xl bg-subtle p-1 text-sm sm:max-w-sm">{(["big", "mini"] as const).map((id) => <button key={id} type="button" data-games-part={id} aria-pressed={part === id} onClick={() => show(id)} className={`press min-h-11 rounded-xl ${part === id ? "bg-elev font-semibold shadow-sm" : "text-muted"}`}>{id === "big" ? tx({ ru: "Игры", en: "Games", kk: "Ойындар" }) : tx({ ru: "Мини-игры", en: "Mini games", kk: "Шағын ойындар" })}</button>)}</div>
        {!gate ? <div className="mt-4 h-72 animate-pulse rounded-[1.75rem] bg-subtle motion-reduce:animate-none" aria-hidden /> : part === "big" ? <>{seen("novella") ? <><button type="button" data-game-id="novella" className="press nv-door" onClick={() => setOpen("novella")}>
          <img src="/novella/dmitry-shirt.webp" alt="" /><img src="/novella/alisa-velvet-chestnut.webp" alt="" />
          <div><h3>{tx({ ru: "Белая ночь", en: "White Night", kk: "Ақ түн" })}</h3><p>{tx({ ru: "Новелла для взрослых. Дом на Мойке, украденная картина и выборы, от которых зависит всё. 18+", en: "A visual novel for adults: a stolen painting and choices that decide everything. 18+, in Russian", kk: "Ересектерге арналған новелла: ұрланған сурет және бәрін шешетін таңдаулар. 18+, орыс тілінде" })}</p><em>{tx({ ru: "Открыть", en: "Open", kk: "Ашу" })}</em></div>
        </button>
        {hider("novella")}</> : null}
        {seen("career") ? <><button type="button" data-game-id="career" className="press cr-door" onClick={() => setOpen("career")}>
          <img src={careerFace(15)} alt="" /><img src={careerFace(1)} alt="" />
          <div><h3>{tx({ ru: "Карьера во Fusion Catering", en: "A Career at Fusion Catering", kk: "Fusion Catering мансабы" })}</h3>
            <p>{tx({ ru: "Вова приехал в Петербург с одним пиджаком. Доведите его от студента до владельца компании: 15 должностей, магазин, выбор в сюжете и вубли за каждое повышение.", en: "Vova came to Petersburg with one jacket. Take him from a student to the owner of the company: 15 jobs, a shop, choices in the story and Vubli for every promotion.", kk: "Вова Петерборға жалғыз пиджакпен келді. Оны студенттен компания иесіне жеткізіңіз: 15 қызмет, дүкен, оқиғадағы таңдау және әр жоғарылау үшін вубль." })}</p>
            <em>{tx({ ru: "Играть", en: "Play", kk: "Ойнау" })}</em></div>
        </button>
        {hider("career")}
        <h3 className="mt-6 font-serif text-xl tracking-tight">{tx({ ru: "Путь Вовы", en: "Vova's road", kk: "Вованың жолы" })}</h3>
        <ol className="cr-road">{STAGES.map((one, at) => { const known = at < 3 || at === STAGES.length - 1; return <li key={one.name.ru} data-closed={!known || undefined}><span className="cr-face"><img src={careerFace(at + 1)} alt="" loading="lazy" /></span>{known ? tx(one.name) : "???"}</li>; })}</ol></> : null}
        {!seen("novella") && !seen("career") ? <p className="mt-4 rounded-2xl border border-line bg-elev p-5 text-center text-sm text-muted">{tx({ ru: "Большие игры сейчас на доработке. Загляните в мини-игры.", en: "The big games are being worked on. Try the mini games.", kk: "Үлкен ойындар жетілдірілуде. Шағын ойындарды көріңіз." })}</p> : null}
        </> : <>
        {view && !seen(view.game) ? null : view ? <ArenaHall view={view} onView={setView} onPlay={() => setOpen("daily")} /> : failed
          ? <p className="mt-4 rounded-2xl border border-line bg-elev p-4 text-sm text-muted">{tx({ ru: "Забег дня сейчас не открылся. Остальные игры работают.", en: "The run of the day did not open. The other games work.", kk: "Күн жарысы ашылмады. Басқа ойындар істейді." })}</p>
          : <div className="mt-4 h-52 animate-pulse rounded-[1.75rem] bg-subtle motion-reduce:animate-none" aria-hidden />}
        <div className="mt-6 flex items-baseline justify-between gap-3">
          <h3 className="font-serif text-xl tracking-tight">{tx({ ru: "Все мини-игры", en: "All mini games", kk: "Барлық шағын ойын" })}</h3>
          {view ? <p className="text-end text-xs leading-relaxed text-muted tabular-nums">{got ? <span className="block">{got}</span> : null}{tx({ ru: `За игры: ${view.earned} из ${view.cap} вуб`, en: `For games: ${view.earned} of ${view.cap} Vubli`, kk: `Ойын үшін: ${view.earned} / ${view.cap} вуб` })}</p> : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 min-[650px]:grid-cols-3 min-[1120px]:grid-cols-5">
          {CATALOG.filter(seen).map((id, i) => {
            return <div key={id} className="min-w-0"><button type="button" data-game-id={id} onClick={() => setOpen(id)} className="game-tile press group flex w-full min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-elev text-start">
              <span className="relative block aspect-[5/4] w-full overflow-hidden bg-[#21172f]">
                <img src={`/games/${id}-v2.webp`} alt="" width="512" height="512" loading={i < 2 ? "eager" : "lazy"} decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transform-none" />
              </span>
              <span className="px-3 py-3"><span className="block text-sm font-semibold leading-snug">{tx(isRunGame(id) ? GAME_TEXT[id].name : EXTRA[id])}</span><span className="mt-1 block text-xs text-muted tabular-nums">{note(id)}</span></span>
            </button>{hider(id)}</div>;
          })}
        </div>
        <p className="mt-4 rounded-2xl bg-subtle p-4 text-xs leading-relaxed text-muted">{tx({
          ru: `Сервер повторяет каждый раунд по ходам и сам считает награду. За игры можно получить до ${DAY_CAP} вублей за 24 часа, отдельно — серия, задания, лига и прилавок. После лимита играть можно дальше.`,
          en: `The server repeats every round move by move and counts the prize itself. Games pay up to ${DAY_CAP} Vubli in 24 hours; the streak, quests, league and stall are separate. You can keep playing after the cap.`,
          kk: `Сервер әр кезеңді жүріс бойынша қайталап, сыйақыны өзі есептейді. Ойындар 24 сағатта ${DAY_CAP} вубльге дейін береді; серия, тапсырма, лига және сөре бөлек. Шектен кейін де ойнай беруге болады.`,
        })}</p></>}
      </div>
    </div>
  );
}
