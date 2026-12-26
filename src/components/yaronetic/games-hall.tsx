import { useCallback, useEffect, useRef, useState } from "react";
import { Flower2, Grid3X3, Layers3, Orbit, Volume2, VolumeX } from "lucide-react";
import { ArenaGame } from "@/components/yaronetic/arena-game";
import { ArenaHall } from "@/components/yaronetic/arena-hall";
import { GAME_TEXT } from "@/components/yaronetic/arena-text";
import { StallGame } from "@/components/yaronetic/merge-game";
import { LightsGame, MemoryGame } from "@/components/yaronetic/puzzle-games";
import { SpaceQuizGame } from "@/components/yaronetic/space-quiz";
import { useCircleNest } from "@/lib/circle-history";
import { getArena, type ArenaView } from "@/lib/games/arena.fn";
import { STALL } from "@/lib/games/payout";
import { DAY_CAP, PRIZES } from "@/lib/games/rewards";
import { isRunGame, type RunGame } from "@/lib/games/run";
import { useTx } from "@/lib/lang";

const SOUND_KEY = "vvvion.arcade.sound";
type Extra = "stall" | "memory" | "lights" | "trivia";
type CatalogId = RunGame | Extra;
const CATALOG: CatalogId[] = ["stall", "snake", "tiles", "mine", "garden", "blocks", "slide", "memory", "lights", "trivia"];
const COVERS = {
  garden: { icon: Flower2, wash: "radial-gradient(circle at 58% 28%, #487f6a, #173645 67%, #122a35)", ink: "#b9f1c2" },
  blocks: { icon: Layers3, wash: "radial-gradient(circle at 60% 30%, #7454ab, #352656 64%, #231c44)", ink: "#e0cbff" },
  trivia: { icon: Orbit, wash: "radial-gradient(circle at 61% 30%, #426fa0, #192e59 67%, #182349)", ink: "#c5e8ff" },
  slide: { icon: Grid3X3, wash: "radial-gradient(circle at 60% 30%, #a27339, #694838 60%, #452d36)", ink: "#ffe2ab" },
} as const;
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
    try { setSound(localStorage.getItem(SOUND_KEY) === "1"); } catch { /* private mode */ }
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

export function Games() {
  const tx = useTx();
  const [open, setOpen] = useState<CatalogId | "daily" | null>(null);
  const [view, setView] = useState<ArenaView | null>(null);
  const [failed, setFailed] = useState(false);
  const { sound, toggle, chime } = useChime();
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

  if (open === "stall") return <StallGame onBack={back} />;
  if (open === "memory") return <MemoryGame onBack={back} />;
  if (open === "lights") return <LightsGame onBack={back} />;
  if (open === "trivia") return <SpaceQuizGame onBack={back} onComplete={chime} />;
  if (open === "daily" && view) return <ArenaGame key={view.day} game={view.game} daily triesLeft={view.triesLeft} onBack={back} onDone={(result) => setView(result.view)} chime={chime} />;
  if (isRunGame(open)) return <ArenaGame key={open} game={open} onBack={back} onDone={(result) => setView(result.view)} chime={chime} />;

  const note = (id: CatalogId) => {
    const cap = isRunGame(id) ? PRIZES[id].cap : id === "stall" ? STALL.cap : 0;
    if (!cap) return tx({ ru: "Тренировка", en: "Practice", kk: "Жаттығу" });
    return tx({ ru: `Сегодня ${view?.perGame[id] ?? 0} из ${cap} вуб`, en: `${view?.perGame[id] ?? 0} of ${cap} Vubli today`, kk: `Бүгін ${view?.perGame[id] ?? 0} / ${cap} вуб` });
  };
  // Everything the games gave in the last day, not only the rounds: a streak and quests are paid apart.
  const parts = view ? ([["streak", tx({ ru: "серия", en: "streak", kk: "серия" })], ["quest", tx({ ru: "задания", en: "quests", kk: "тапсырма" })], ["league", tx({ ru: "лига", en: "league", kk: "лига" })]] as const).filter(([id]) => view.perGame[id]) : [];
  const total = view ? Object.values(view.perGame).reduce<number>((sum, value) => sum + (value ?? 0), 0) : 0;
  const got = view && total ? tx({ ru: "За 24 часа получено", en: "Received in 24 hours", kk: "24 сағатта алынды" }) + ` ${total}` + (parts.length ? ` (${parts.map(([id, name]) => `${name} ${view.perGame[id]}`).join(", ")})` : "") : "";
  return (
    <div className="h-full overflow-y-auto px-4 py-4" data-games-catalog>
      <div className="mx-auto max-w-5xl">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-3xl tracking-tight">{tx({ ru: "Игры", en: "Games", kk: "Ойындар" })}</h2>
            <p className="mt-1 text-sm text-muted">{tx({ ru: "Без ставок и платных ходов. Награды — за результат.", en: "No stakes, no paid moves. Prizes are for the result.", kk: "Бәс те, ақылы жүріс те жоқ. Сыйақы нәтиже үшін." })}</p>
          </div>
          <button type="button" aria-pressed={sound} aria-label={tx({ ru: "Звуки игр", en: "Game sounds", kk: "Ойын дыбыстары" })} onClick={toggle} className="press grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-elev">
            {sound ? <Volume2 aria-hidden className="size-5 text-accent" /> : <VolumeX aria-hidden className="size-5 text-muted" />}
          </button>
        </div>
        {view ? <ArenaHall view={view} onView={setView} onPlay={() => setOpen("daily")} /> : failed
          ? <p className="mt-4 rounded-2xl border border-line bg-elev p-4 text-sm text-muted">{tx({ ru: "Забег дня сейчас не открылся. Остальные игры работают.", en: "The run of the day did not open. The other games work.", kk: "Күн жарысы ашылмады. Басқа ойындар істейді." })}</p>
          : <div className="mt-4 h-52 animate-pulse rounded-[1.75rem] bg-subtle motion-reduce:animate-none" aria-hidden />}
        <div className="mt-6 flex items-baseline justify-between gap-3">
          <h3 className="font-serif text-xl tracking-tight">{tx({ ru: "Все игры", en: "All games", kk: "Барлық ойын" })}</h3>
          {view ? <p className="text-end text-xs leading-relaxed text-muted tabular-nums">{got ? <span className="block">{got}</span> : null}{tx({ ru: `За игры: ${view.earned} из ${view.cap} вуб`, en: `For games: ${view.earned} of ${view.cap} Vubli`, kk: `Ойын үшін: ${view.earned} / ${view.cap} вуб` })}</p> : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 min-[650px]:grid-cols-3 min-[1120px]:grid-cols-5">
          {CATALOG.map((id, i) => {
            const cover = id in COVERS ? COVERS[id as keyof typeof COVERS] : null;
            const Icon = cover?.icon;
            return <button key={id} type="button" data-game-id={id} onClick={() => setOpen(id)} className="game-tile press group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-elev text-start">
              <span className="relative grid aspect-[5/4] w-full place-items-center overflow-hidden bg-[#21172f]" style={cover ? { background: cover.wash, color: cover.ink } : undefined}>
                {Icon ? <span className="grid size-[55%] place-items-center rounded-[36%] border border-white/35 bg-white/10 shadow-xl motion-safe:transition-transform motion-safe:group-hover:scale-105"><Icon className="size-[55%]" aria-hidden strokeWidth={1.35} /></span>
                  : <img src={`/games/${id}-v2.webp`} alt="" width="512" height="512" loading={i < 2 ? "eager" : "lazy"} decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transform-none" />}
              </span>
              <span className="px-3 py-3"><span className="block text-sm font-semibold leading-snug">{tx(isRunGame(id) ? GAME_TEXT[id].name : EXTRA[id])}</span><span className="mt-1 block text-xs text-muted tabular-nums">{note(id)}</span></span>
            </button>;
          })}
        </div>
        <p className="mt-4 rounded-2xl bg-subtle p-4 text-xs leading-relaxed text-muted">{tx({
          ru: `Сервер повторяет каждый раунд по ходам и сам считает награду. За игры можно получить до ${DAY_CAP} вублей за 24 часа, отдельно — серия, задания, лига и прилавок. После лимита играть можно дальше.`,
          en: `The server repeats every round move by move and counts the prize itself. Games pay up to ${DAY_CAP} Vubli in 24 hours; the streak, quests, league and stall are separate. You can keep playing after the cap.`,
          kk: `Сервер әр кезеңді жүріс бойынша қайталап, сыйақыны өзі есептейді. Ойындар 24 сағатта ${DAY_CAP} вубльге дейін береді; серия, тапсырма, лига және сөре бөлек. Шектен кейін де ойнай беруге болады.`,
        })}</p>
      </div>
    </div>
  );
}
