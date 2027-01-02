import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Music2, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { Spinner } from "@/components/yaronetic/spinner";
import { appSavedQueue } from "@/lib/app-bridge";
import { useTx } from "@/lib/lang";
import { trackLook, type TrackInfo } from "@/lib/music/info";
import { useMusicLists } from "@/lib/music/lists-client";
import { musicBits } from "@/lib/music/tags";
import { nativeState } from "@/lib/player/native";
import { watchSongs } from "@/lib/player/kept";
import { startMusicSync } from "@/lib/player/sync";
import { bootPlayer, closePlayer, EMPTY_DECK, goNext, goPrev, openAlbum, playerInApp, playerLength, playerPosition, readDeck, resumeNativeQueue, setMode, subscribeDeck, togglePlay, type Deck } from "@/lib/player/store";
import { isLive } from "@/lib/radio/stations";
import { cn } from "@/lib/utils";
import "./music-player.css";

export { addSongs, forgetTrack, openAlbum } from "@/lib/player/store";

const loadPlayer = () => import("./music-player");
const MusicPlayer = lazy(loadPlayer);
const AddToList = lazy(() => import("./music-lists").then((module) => ({ default: module.AddToList })));

/** Tags of a file once its row is on the screen. */
export function useTrackInfo(src: string, name: string, art = "", spare = "") {
  const row = useRef<HTMLElement | null>(null);
  const [info, setInfo] = useState<TrackInfo | null>(null);
  useEffect(() => {
    let gone = false;
    setInfo(null);
    const read = () => { trackLook(src, name, art, spare).then((next) => { if (!gone) setInfo(next); }).catch(() => undefined); };
    if (!row.current || typeof IntersectionObserver === "undefined") { read(); return () => { gone = true; }; }
    const seen = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { seen.disconnect(); read(); } }, { rootMargin: "300px" });
    seen.observe(row.current);
    return () => { gone = true; seen.disconnect(); };
  }, [art, name, spare, src]);
  return { row, info };
}

export function MusicCard({ name, src, mine }: { name: string; src: string; mine?: boolean }) {
  const tx = useTx();
  const { row, info } = useTrackInfo(src, name);
  const sub = [info?.artist, musicBits(info, 0)].filter(Boolean).join(" · ");
  return (
    <button ref={(node) => { row.current = node; }} type="button" className={cn("press mt-1.5 flex w-full items-center gap-2 rounded-2xl border px-2 py-2 text-left", mine ? "border-white/25" : "border-line")} onClick={() => openAlbum([{ src, name }])}>
      {info?.cover ? <img src={info.cover} alt="" className="size-12 shrink-0 rounded-xl object-cover" /> : <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-subtle"><Music2 className="size-4 text-muted" aria-hidden /></span>}
      <span className="min-w-0">
        <span className="block truncate text-sm">{info?.title || name.replace(/\.[^.]+$/, "") || name}</span>
        <span className={cn("block truncate text-xs", mine ? "text-accent-fg/75" : "text-faint")}>{sub || tx({ ru: "Слушать", en: "Listen", kk: "Тыңдау" })}</span>
      </span>
    </button>
  );
}

function SavedQueueBar() {
  const tx = useTx();
  const [title, setTitle] = useState("");
  useEffect(() => { const row = appSavedQueue(); setTitle(row?.has && !nativeState() ? row.title || "" : ""); }, []);
  if (!title) return null;
  return (
    <button type="button" className="press fixed inset-x-3 bottom-[max(0.8rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center rounded-2xl border border-line bg-elev px-3 py-2 text-left text-sm shadow-[var(--shadow)]" onClick={() => resumeNativeQueue()}>
      {tx({ ru: `Продолжить: ${title}`, en: `Continue: ${title}`, kk: `Жалғастыру: ${title}` })}
    </button>
  );
}

function MiniLine({ deck }: { deck: Deck }) {
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const draw = () => { const length = playerLength(); if (line.current) line.current.style.transform = `scaleX(${length > 0 ? Math.min(1, playerPosition() / length) : 0})`; };
    draw();
    if (!deck.playing) { const late = window.setTimeout(draw, 400); return () => window.clearTimeout(late); }
    const timer = window.setInterval(() => { if (!document.hidden) draw(); }, 500);
    return () => window.clearInterval(timer);
  }, [deck.playing, deck.track?.key]);
  return <span className="vv-mini-line" aria-hidden><span ref={line} /></span>;
}

export function MusicDock() {
  const tx = useTx();
  const deck = useSyncExternalStore(subscribeDeck, readDeck, () => EMPTY_DECK);
  const { asking } = useMusicLists();
  const [booted, setBooted] = useState(false);
  useEffect(() => { bootPlayer(); setBooted(true); startMusicSync(); watchSongs(); }, []);
  const track = deck.track;
  const miniOpen = booted && track !== null && deck.mode === "mini";
  const mini = useRef<HTMLDivElement>(null);

  // The full screen is a separate file; once a queue exists it is worth having at hand.
  useEffect(() => { if (track) void loadPlayer(); }, [track]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const dock = mini.current;
    if (!miniOpen || !dock) { root.style.removeProperty("--player-dock"); return; }
    const update = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      if (height === 0) root.style.removeProperty("--player-dock");
      else root.style.setProperty("--player-dock", `calc(${height}px + max(0.75rem, env(safe-area-inset-bottom, 0px)) + 0.375rem)`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(dock);
    update();
    return () => { observer.disconnect(); root.style.removeProperty("--player-dock"); };
  }, [miniOpen]);

  if (!booted) return null;
  const sheet = asking ? <Suspense><AddToList /></Suspense> : null;
  // The app draws the player over the page; here stays only its place, so that nothing is hidden under it.
  if (playerInApp()) return <>{track ? <div ref={mini} aria-hidden data-player-mini className="player-mini-position pointer-events-none invisible fixed inset-x-2 h-16" /> : null}{sheet}</>;
  if (!track) return <><SavedQueueBar />{sheet}</>;
  if (deck.mode === "full") return <><Suspense fallback={<div className="vv-player" aria-busy="true" />}><MusicPlayer deck={deck} /></Suspense>{sheet}</>;
  const round = "press grid size-11 shrink-0 place-items-center rounded-full";
  return (
    <>
      <div ref={mini} role="region" aria-label={tx({ ru: "Мини-плеер", en: "Mini player", kk: "Шағын ойнатқыш" })} data-player-mini className="player-mini-position vv-mini fixed inset-x-3 z-[60] mx-auto flex h-16 max-w-2xl items-center gap-1 rounded-2xl border border-line bg-elev px-2 shadow-[var(--shadow)] sm:inset-x-3">
        <button type="button" className="press shrink-0" onClick={() => setMode("full")} aria-label={tx({ ru: "Открыть плеер", en: "Open the player", kk: "Ойнатқышты ашу" })}>
          {track.cover ? <img src={track.cover} alt="" className="size-11 rounded-xl object-cover" /> : <span className="grid size-11 place-items-center rounded-xl bg-subtle"><Music2 className="size-4" aria-hidden /></span>}
        </button>
        {/* Both lines are one button: on a touch screen a button of its own grows to 44px and pushes the second line out. */}
        <button type="button" className="press ml-1 flex h-full min-w-0 flex-1 flex-col items-stretch justify-center text-left" onClick={() => setMode("full")}>
          <span className="block truncate text-sm font-medium leading-5">{track.title}</span>
          <span className="block truncate text-xs leading-4 text-faint">
            {deck.remote && deck.playing ? <span className="text-accent">{tx({ ru: `Играет: ${deck.elsewhere}`, en: `Playing on ${deck.elsewhere}`, kk: `Ойнап тұр: ${deck.elsewhere}` })}</span> : deck.trouble ? tx({ ru: "Не загрузился", en: "Did not load", kk: "Жүктелмеді" }) : isLive(track.src) ? `${tx({ ru: "Эфир", en: "Live", kk: "Эфир" })} · ${track.artist}` : track.artist ? track.artist : tx({ ru: "Музыка", en: "Music", kk: "Музыка" })}
          </span>
        </button>
        <button type="button" className={`${round} text-muted max-sm:hidden`} aria-label={tx({ ru: "Назад", en: "Previous", kk: "Алдыңғы" })} onClick={goPrev}><SkipBack className="size-4 fill-current" aria-hidden /></button>
        <button type="button" data-vv-play className={`${round} bg-accent text-accent-fg`} aria-label={deck.playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })} onClick={togglePlay}>
          {deck.playing ? deck.waiting ? <Spinner className="size-4" /> : <Pause className="size-4" aria-hidden /> : <Play className="size-4 fill-current" aria-hidden />}
        </button>
        <button type="button" className={`${round} text-muted`} aria-label={tx({ ru: "Дальше", en: "Next", kk: "Келесі" })} onClick={() => goNext()}><SkipForward className="size-4 fill-current" aria-hidden /></button>
        <button type="button" className={`${round} -ml-1 text-muted`} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={closePlayer}><X className="size-4" aria-hidden /></button>
        <MiniLine deck={deck} />
      </div>
      {sheet}
    </>
  );
}
