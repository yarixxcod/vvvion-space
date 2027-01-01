import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Captions, ChevronDown, GripVertical, Heart, Library, ListMusic, ListPlus, MonitorSmartphone, Moon, Music2, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Trash2, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { ArtistNames } from "@/components/yaronetic/artist-card";
import { Spinner } from "@/components/yaronetic/spinner";
import { pushBackLayer } from "@/lib/app-back";
import { txNow, useLang, useTx } from "@/lib/lang";
import { musicMeaning } from "@/lib/music/dj";
import { askPlaylist, loadMusicLists, songOf, toggleLike, useMusicLists } from "@/lib/music/lists-client";
import { parseLrc, type LrcLine } from "@/lib/music/lrc";
import { findLyrics } from "@/lib/music/lyrics";
import { musicBits } from "@/lib/music/tags";
import { volumeWorks } from "@/lib/player/engine";
import { EQ_PRESETS, type EqPreset } from "@/lib/player/eq";
import {
  canFade, clearUpcoming, closePlayer, cycleRepeat, describeTrack, goNext, goPrev, jumpTo, listenHere, moveTrack, playerBuffered, playerLength, playerPosition, removeTrack, seekTo,
  setMode, setPanel, setSleep, setSound, soundTools, togglePlay, toggleShuffle, type Deck, type Track,
} from "@/lib/player/store";
import { isLive } from "@/lib/radio/stations";
import { MusicLists } from "./music-lists";
import "./music-player.css";

const clock = (value: number) => {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const total = Math.floor(value);
  const minutes = Math.floor(total / 60);
  return minutes < 60 ? `${minutes}:${String(total % 60).padStart(2, "0")}` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/** Only the part that shows time is drawn again as the track goes, not the whole player. */
function useClock(every: number, live: boolean) {
  const [at, setAt] = useState(playerPosition);
  useEffect(() => {
    const pull = () => { if (!document.hidden) setAt(playerPosition()); };
    pull();
    if (!live) { const late = window.setTimeout(pull, 250); return () => window.clearTimeout(late); }
    const timer = window.setInterval(pull, every);
    document.addEventListener("visibilitychange", pull);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", pull); };
  }, [every, live]);
  return [at, setAt] as const;
}

export function Cover({ track, className }: { track: Track; className: string }) {
  return track.cover ? <img src={track.cover} alt="" className={className} draggable={false} /> : <span className={`${className} vv-cover-none`}><Music2 aria-hidden /></span>;
}

function Seek({ deck }: { deck: Deck }) {
  const tx = useTx();
  const [at, setAt] = useClock(250, true);
  const [drag, setDrag] = useState<number | null>(null);
  const length = playerLength();
  const shown = drag ?? Math.min(at, length || at);
  const part = (value: number) => `${length > 0 ? Math.min(100, Math.max(0, (value / length) * 100)) : 0}%`;
  const pick = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / (box.width || 1))) * length;
  };
  const go = (value: number) => { const to = Math.min(length, Math.max(0, value)); seekTo(to); setAt(to); };
  return (
    <div className="vv-seek">
      <div role="slider" tabIndex={0} className="vv-seek-line" data-seek aria-label={tx({ ru: "Место в треке", en: "Position in the track", kk: "Тректегі орны" })}
        aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(shown)} aria-valuetext={`${clock(shown)} / ${clock(length)}`}
        onPointerDown={(event) => { if (!length) return; event.currentTarget.setPointerCapture(event.pointerId); setDrag(pick(event)); }}
        onPointerMove={(event) => { if (drag !== null) setDrag(pick(event)); }}
        onPointerUp={() => { if (drag !== null) go(drag); setDrag(null); }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(event) => {
          const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[event.key];
          if (by) { event.preventDefault(); go(playerPosition() + by); }
          else if (event.key === "Home") go(0);
        }}>
        <i className="vv-seek-rail">
          {length > 0 ? playerBuffered().map((span) => <i key={span.start} className="vv-seek-ready" style={{ left: part(span.start), width: part(span.end - span.start) }} />) : null}
          <i className="vv-seek-done" style={{ width: part(shown) }} />
        </i>
        <i className="vv-seek-dot" style={{ left: part(shown) }} />
      </div>
      <p><span>{clock(shown)}</span><span>{deck.waiting ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : null}</span><span>{length > 0 ? clock(length) : "–:––"}</span></p>
    </div>
  );
}

function Lyrics({ track }: { track: Track }) {
  const tx = useTx();
  const [at] = useClock(90, true);
  const box = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ lines: LrcLine[]; plain: string; state: "wait" | "none" | "music" | "ok" }>({ lines: [], plain: "", state: "wait" });
  const length = Math.round(playerLength());
  const touched = useRef(0);

  useEffect(() => {
    if (!track.known) return;
    let gone = false;
    setFound({ lines: [], plain: "", state: "wait" });
    findLyrics({ data: { track: track.title, artist: track.artist, album: track.album, duration: length } }).then((lyric) => {
      if (gone) return;
      const lines = lyric.synced ? parseLrc(lyric.synced) : [];
      setFound({ lines, plain: lines.length ? "" : lyric.plain, state: lines.length || lyric.plain ? "ok" : lyric.instrumental ? "music" : "none" });
    }).catch(() => { if (!gone) setFound({ lines: [], plain: "", state: "none" }); });
    return () => { gone = true; };
  }, [length, track.album, track.artist, track.known, track.title]);

  let current = -1;
  found.lines.forEach((line, i) => { if (line.at <= at + 0.12) current = i; });
  useEffect(() => {
    const node = box.current?.querySelector<HTMLElement>("[data-now]");
    if (!box.current || !node || Date.now() - touched.current < 4_000) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current.scrollTo({ top: Math.max(0, node.offsetTop - box.current.clientHeight * 0.38), behavior: calm ? "auto" : "smooth" });
  }, [current]);

  const hold = () => { touched.current = Date.now(); };
  return (
    <div className="vv-words">
    {found.state === "ok" ? <Meaning track={track} length={length} /> : null}
    <div ref={box} className="vv-lyrics" onWheel={hold} onTouchMove={hold}>
      {found.lines.length ? found.lines.map((line, i) => (
        <button type="button" key={`${line.at}-${i}`} data-now={i === current ? "" : undefined} data-near={Math.abs(i - current) === 1 ? "" : undefined} onClick={() => { touched.current = 0; seekTo(line.at); }}>
          {i === current && line.words?.length ? line.words.map((word, w) => <span key={w} data-sung={word.at <= at + 0.05 ? "" : undefined}>{w ? " " : ""}{word.text}</span>) : line.text || "♪"}
        </button>
      )) : found.plain ? <p className="vv-lyrics-plain">{found.plain}</p> : <p className="vv-player-note">{
        found.state === "wait" ? tx({ ru: "Ищем текст…", en: "Looking for the lyrics…", kk: "Мәтін ізделуде…" })
          : found.state === "music" ? tx({ ru: "Это инструментал, слов нет.", en: "Instrumental, no words here.", kk: "Бұл аспаптық музыка, сөзі жоқ." })
            : tx({ ru: "Текст не нашёлся.", en: "No lyrics found.", kk: "Мәтін табылмады." })}</p>}
    </div>
    </div>
  );
}

/** What the song is about, told by a model once the person asks. */
function Meaning({ track, length }: { track: Track; length: number }) {
  const tx = useTx();
  const lang = useLang();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function ask() {
    if (text) { setText(""); return; }
    setBusy(true);
    try { const answer = await musicMeaning({ data: { track: track.title, artist: track.artist, album: track.album, duration: length, lang } }); if (alive.current) setText(answer.text); }
    catch (error) { if (alive.current) toast.error(error instanceof Error && error.message ? error.message : txNow({ ru: "Не получилось объяснить", en: "Could not explain", kk: "Түсіндіру мүмкін болмады" })); }
    if (alive.current) setBusy(false);
  }
  return <div className="vv-meaning">
    <button type="button" className="press" aria-expanded={Boolean(text)} disabled={busy} onClick={() => void ask()}>{busy ? <Spinner /> : text ? <X aria-hidden /> : <Sparkles aria-hidden />}{text ? tx({ ru: "Скрыть", en: "Hide", kk: "Жасыру" }) : tx({ ru: "О чём песня", en: "What it is about", kk: "Ән не туралы" })}</button>
    {text ? <p>{text}</p> : null}
  </div>;
}

function Queue({ deck }: { deck: Deck }) {
  const tx = useTx();
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; y: number } | null>(null);
  const start = useRef({ y: 0, row: 60, scroll: 0 });

  useEffect(() => { list.current?.querySelector("[data-current]")?.scrollIntoView({ block: "center" }); }, []);
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const seen = new IntersectionObserver((rows) => { for (const row of rows) if (row.isIntersecting && row.target instanceof HTMLElement && row.target.dataset.key) describeTrack(row.target.dataset.key); }, { root, rootMargin: "120px" });
    for (const row of root.children) seen.observe(row);
    return () => seen.disconnect();
  }, [deck.queue.length]);

  function move(event: ReactPointerEvent, at: number) {
    const root = list.current;
    if (!drag || !root) return;
    const edge = root.getBoundingClientRect();
    if (event.clientY < edge.top + 48) root.scrollTop -= 9;
    if (event.clientY > edge.bottom - 48) root.scrollTop += 9;
    const y = event.clientY - start.current.y + root.scrollTop - start.current.scroll;
    setDrag({ from: at, to: Math.min(deck.queue.length - 1, Math.max(0, at + Math.round(y / start.current.row))), y });
  }
  function drop() { if (drag && drag.from !== drag.to) moveTrack(drag.from, drag.to); setDrag(null); }
  const shift = (at: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (at === drag.from) return { transform: `translateY(${drag.y}px)`, zIndex: 2 };
    const by = drag.from < at && at <= drag.to ? -1 : drag.from > at && at >= drag.to ? 1 : 0;
    return { transform: by ? `translateY(${by * start.current.row}px)` : undefined, transition: "transform .16s" };
  };

  return (
    <div className="vv-queue">
      <div className="vv-queue-head">
        <p>{tx({ ru: "Очередь", en: "Queue", kk: "Кезек" })} · {deck.queue.length}</p>
        <button type="button" className="press" onClick={() => askPlaylist(deck.queue.map(songOf))}><ListPlus aria-hidden />{tx({ ru: "В плейлист", en: "To a playlist", kk: "Плейлистке" })}</button>
        {deck.remote ? null : <button type="button" className="press" disabled={deck.index >= deck.queue.length - 1} onClick={clearUpcoming} aria-label={tx({ ru: "Убрать всё, что дальше", en: "Clear what is next", kk: "Келесілерін тазарту" })}><Trash2 aria-hidden /></button>}
      </div>
      <ul ref={list}>
        {deck.queue.map((track, at) => (
          <li key={track.key} data-key={track.key} data-current={at === deck.index ? "" : undefined} data-drag={drag?.from === at ? "" : undefined} style={shift(at)}>
            <button type="button" className="press vv-queue-row" aria-current={at === deck.index ? "true" : undefined} onClick={() => jumpTo(at)}>
              <Cover track={track} className="vv-queue-cover" />
              <span><b>{track.title}</b><small>{track.artist || tx({ ru: "Неизвестный исполнитель", en: "Unknown artist", kk: "Белгісіз орындаушы" })}</small></span>
            </button>
            {deck.remote ? null : <><button type="button" className="press vv-queue-side" onClick={() => removeTrack(at)} aria-label={`${tx({ ru: "Убрать из очереди", en: "Remove from the queue", kk: "Кезектен алып тастау" })}: ${track.title}`}><X aria-hidden /></button>
            <button type="button" className="vv-queue-side vv-queue-grip" aria-label={`${tx({ ru: "Переставить, стрелки вверх и вниз", en: "Move, use up and down arrows", kk: "Жылжыту, жоғары және төмен көрсеткілер" })}: ${track.title}`}
              onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); start.current = { y: event.clientY, row: event.currentTarget.closest("li")?.offsetHeight || 60, scroll: list.current?.scrollTop ?? 0 }; setDrag({ from: at, to: at, y: 0 }); }}
              onPointerMove={(event) => move(event, at)} onPointerUp={drop} onPointerCancel={() => setDrag(null)}
              onKeyDown={(event) => { const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0; if (by) { event.preventDefault(); moveTrack(at, at + by); } }}><GripVertical aria-hidden /></button></>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Chips<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: readonly (readonly [T, string])[]; onPick: (value: T) => void }) {
  return (
    <div className="vv-sound-group" role="group" aria-label={label}>
      <p>{label}</p>
      <div>{options.map(([id, text]) => <button key={id} type="button" className="press" aria-pressed={id === value} onClick={() => onPick(id)}>{text}</button>)}</div>
    </div>
  );
}

function SoundPanel({ deck }: { deck: Deck }) {
  const tx = useTx();
  const { sound, sleep } = deck;
  const [slider] = useState(volumeWorks);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);
  const names: Record<EqPreset, string> = {
    flat: tx({ ru: "Как в файле", en: "As recorded", kk: "Файлдағыдай" }), bass: tx({ ru: "Басы", en: "Bass", kk: "Бас" }), vocal: tx({ ru: "Голос", en: "Vocals", kk: "Дауыс" }),
    bright: tx({ ru: "Ярче", en: "Bright", kk: "Айқын" }), warm: tx({ ru: "Теплее", en: "Warm", kk: "Жылы" }), night: tx({ ru: "Ночь", en: "Night", kk: "Түн" }),
  };
  const off = tx({ ru: "Выкл", en: "Off", kk: "Өшірулі" });
  const min = tx({ ru: "мин", en: "min", kk: "мин" });
  const sleeping = !sleep ? "off" : "track" in sleep ? "track" : "time";
  const left = sleep && "until" in sleep ? Math.max(1, Math.ceil((sleep.until - now) / 60_000)) : 0;
  return (
    <div className="vv-sound">
      {soundTools() ? <>
        <Chips label={tx({ ru: "Звучание", en: "Tone", kk: "Дыбыс реңі" })} value={sound.preset} options={EQ_PRESETS.map((id) => [id, names[id]] as const)} onPick={(preset) => setSound({ preset })} />
        <label className="vv-sound-switch"><span><b>{tx({ ru: "Ровная громкость", en: "Even loudness", kk: "Біркелкі дауыс" })}</b><small>{tx({ ru: "Тихие песни громче, громкие тише", en: "Quiet songs louder, loud ones quieter", kk: "Баяу әндер қаттырақ, қаттылары баяуырақ" })}</small></span>
          <input type="checkbox" role="switch" checked={sound.even} onChange={(event) => setSound({ even: event.target.checked })} /></label>
        <Chips label={tx({ ru: "Скорость", en: "Speed", kk: "Жылдамдық" })} value={sound.rate} options={[0.75, 1, 1.25, 1.5, 2].map((rate) => [rate, `${rate}×`] as const)} onPick={(rate) => setSound({ rate })} />
      </> : null}
      {canFade() ? <Chips label={tx({ ru: "Плавный переход", en: "Crossfade", kk: "Жұмсақ ауысу" })} value={sound.crossfade} options={[[0, off], ...[3, 6, 9].map((sec) => [sec, `${sec} ${tx({ ru: "с", en: "s", kk: "с" })}`] as const)]} onPick={(crossfade) => setSound({ crossfade })} /> : null}
      {canFade() && slider ? <label className="vv-sound-volume"><Volume2 aria-hidden /><input type="range" min={0} max={1} step={0.01} value={sound.volume} aria-label={tx({ ru: "Громкость", en: "Volume", kk: "Дауыс деңгейі" })} onChange={(event) => setSound({ volume: Number(event.target.value) })} /></label> : null}
      <Chips label={left ? `${tx({ ru: "Таймер сна, осталось", en: "Sleep timer, left", kk: "Ұйқы таймері, қалды" })} ${left} ${min}` : tx({ ru: "Таймер сна", en: "Sleep timer", kk: "Ұйқы таймері" })} value={sleeping === "time" ? -1 : sleeping === "track" ? 1 : 0}
        options={[[0, off], ...[15, 30, 45, 60].map((m) => [m, `${m} ${min}`] as const), [1, tx({ ru: "До конца трека", en: "End of track", kk: "Трек соңына дейін" })]]}
        onPick={(value) => setSleep(value === 0 ? null : value === 1 ? { track: true } : { minutes: value })} />
    </div>
  );
}

export function LikeButton({ track, className }: { track: Track; className: string }) {
  const tx = useTx();
  const { liked, signedOut, ready } = useMusicLists();
  useEffect(() => { void loadMusicLists(); }, []);
  const song = songOf(track);
  if (!song || !ready || signedOut) return null;
  const on = liked.has(song.src);
  return <button type="button" className={className} aria-pressed={on} aria-label={tx({ ru: "Любимое", en: "Liked", kk: "Таңдаулы" })}
    onClick={() => { toggleLike(song).catch(() => toast.error(txNow({ ru: "Не получилось сохранить", en: "Could not save", kk: "Сақталмады" }))); }}><Heart aria-hidden fill={on ? "currentColor" : "none"} /></button>;
}

/** The cover follows the finger: sideways changes the track, down folds the player. */
function useSwipe() {
  const from = useRef<{ x: number; y: number; id: number } | null>(null);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const end = useCallback(() => { from.current = null; setShift({ x: 0, y: 0 }); }, []);
  return {
    shift,
    bind: {
      onPointerDown: (event: ReactPointerEvent) => { if (event.isPrimary && !(event.target as Element).closest("button,a")) from.current = { x: event.clientX, y: event.clientY, id: event.pointerId }; },
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        const start = from.current;
        if (!start || start.id !== event.pointerId) return;
        const x = event.clientX - start.x, y = event.clientY - start.y;
        if (Math.abs(x) + Math.abs(y) > 8 && !event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
        setShift(Math.abs(x) > Math.abs(y) ? { x, y: 0 } : { x: 0, y: Math.max(0, y) });
      },
      onPointerUp: () => { const { x, y } = shift; end(); if (y > 90) setMode("mini"); else if (x < -70) goNext(); else if (x > 70) goPrev(); },
      onPointerCancel: end,
    },
  };
}

export default function MusicPlayer({ deck }: { deck: Deck }) {
  const tx = useTx();
  const track = deck.track!;
  const root = useRef<HTMLDivElement>(null);
  const { shift, bind } = useSwipe();
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 960px)").matches);
  const live = isLive(track.src);
  const picked = live && deck.panel === "lyrics" ? "cover" : deck.panel;
  const panel = wide && picked === "cover" ? "queue" : picked;
  const facts = [track.album, track.genre, musicBits(track, 0)].filter(Boolean).join(" · ");
  const song = songOf(track);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 960px)");
    const change = () => setWide(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.current?.focus({ preventScroll: true });
    const back = pushBackLayer(() => setMode("mini"));
    return () => { back(); before?.focus({ preventScroll: true }); };
  }, []);

  function keys(event: ReactKeyboardEvent) {
    if (event.key === "Escape") { event.stopPropagation(); setMode("mini"); return; }
    if (event.key === " " && event.target === root.current) { event.preventDefault(); togglePlay(); return; }
    if (event.key !== "Tab" || !root.current) return;
    const stops = [...root.current.querySelectorAll<HTMLElement>("button:not(:disabled),input,a[href],[tabindex='0']")].filter((node) => node.offsetParent);
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement === edge || document.activeElement === root.current && event.shiftKey) { event.preventDefault(); (event.shiftKey ? stops.at(-1) : stops[0])?.focus(); }
  }

  const tool = (id: Deck["panel"], label: string, Icon: typeof Captions) => (
    <button type="button" className="press" aria-label={label} title={label} aria-pressed={panel === id} onClick={() => setPanel(id)}><Icon aria-hidden /></button>
  );

  return (
    <div ref={root} className="vv-player" role="dialog" aria-modal="true" aria-label={track.title} tabIndex={-1} onKeyDown={keys} data-panel={panel} style={{ "--tint": track.tint || "#2a2440", transform: shift.y ? `translateY(${shift.y}px)` : undefined } as CSSProperties}>
      <div className="vv-player-back" aria-hidden />
      <header>
        <button type="button" className="press" aria-label={tx({ ru: "Свернуть", en: "Minimise", kk: "Жию" })} onClick={() => setMode("mini")}><ChevronDown aria-hidden /></button>
        {deck.remote && deck.playing ? <button type="button" className="press vv-player-there" onClick={listenHere}><MonitorSmartphone aria-hidden /><span><small>{deck.elsewhere}</small><b>{tx({ ru: "Слушать здесь", en: "Listen here", kk: "Осында тыңдау" })}</b></span></button>
          : <p>{tx({ ru: "Сейчас играет", en: "Now playing", kk: "Қазір ойнап тұр" })}</p>}
        <button type="button" className="press" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={closePlayer}><X aria-hidden /></button>
      </header>
      <main>
        <section className="vv-player-now">
          {wide || panel === "cover" ? (
            <div className="vv-player-art" {...bind}>
              <span style={{ transform: shift.x ? `translateX(${shift.x}px) rotate(${shift.x / 40}deg)` : undefined }} data-still={shift.x ? undefined : ""} data-playing={deck.playing ? "" : undefined}><Cover key={track.src} track={track} className="vv-player-cover" /></span>
            </div>
          ) : <PanelBody deck={deck} panel={panel} />}
          <div className="vv-player-name">
            <div>
              <h2>{track.title}</h2>
              <p>{live ? track.artist : track.artist ? <ArtistNames name={track.artist} className="vv-player-artist" /> : tx({ ru: "Неизвестный исполнитель", en: "Unknown artist", kk: "Белгісіз орындаушы" })}</p>
              {facts && (wide || panel === "cover") ? <small>{facts}</small> : null}
            </div>
            <LikeButton track={track} className="press vv-player-icon" />
            {song ? <button type="button" className="press vv-player-icon" aria-label={tx({ ru: "Добавить в плейлист", en: "Add to a playlist", kk: "Плейлистке қосу" })} onClick={() => askPlaylist([song])}><ListPlus aria-hidden /></button> : null}
          </div>
          {deck.trouble ? <p className="vv-player-trouble" role="alert">{live ? tx({ ru: "Станция сейчас не отвечает. Попробуйте ещё раз или выберите другую.", en: "The station does not answer now. Try again or pick another.", kk: "Станция қазір жауап бермейді. Қайталаңыз не басқасын таңдаңыз." }) : tx({ ru: "Трек не загрузился. Нажмите «Слушать», чтобы попробовать ещё раз.", en: "The track did not load. Press Play to try again.", kk: "Трек жүктелмеді. Қайталау үшін «Тыңдау» түймесін басыңыз." })}</p> : null}
          {live ? <p className="vv-player-live" data-on={deck.playing && !deck.waiting ? "" : undefined}><i aria-hidden />{deck.waiting ? tx({ ru: "Подключаемся…", en: "Connecting…", kk: "Қосылып жатырмыз…" }) : deck.playing ? tx({ ru: "В эфире", en: "Live", kk: "Эфирде" }) : tx({ ru: "Эфир на паузе", en: "Paused", kk: "Эфир кідіртілді" })}</p> : <Seek key={track.key} deck={deck} />}
          <div className="vv-player-keys" data-live={live ? "" : undefined}>
            <button type="button" className="press" aria-label={tx({ ru: "Перемешать", en: "Shuffle", kk: "Араластыру" })} aria-pressed={deck.shuffle} onClick={toggleShuffle}><Shuffle aria-hidden /></button>
            <button type="button" className="press" aria-label={tx({ ru: "Назад", en: "Previous", kk: "Алдыңғы" })} onClick={goPrev}><SkipBack aria-hidden /></button>
            <button type="button" className="press vv-player-main" data-vv-play aria-busy={deck.waiting} aria-label={deck.playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })} onClick={togglePlay}>
              {deck.playing ? deck.waiting ? <Spinner /> : <Pause aria-hidden /> : <Play aria-hidden />}
            </button>
            <button type="button" className="press" aria-label={tx({ ru: "Дальше", en: "Next", kk: "Келесі" })} onClick={() => goNext()}><SkipForward aria-hidden /></button>
            <button type="button" className="press" aria-pressed={deck.repeat !== "off"} onClick={cycleRepeat}
              aria-label={deck.repeat === "one" ? tx({ ru: "Повторять трек", en: "Repeating the track", kk: "Тректі қайталау" }) : deck.repeat === "all" ? tx({ ru: "Повторять всё", en: "Repeating all", kk: "Барлығын қайталау" }) : tx({ ru: "Повтор выключен", en: "Repeat is off", kk: "Қайталау өшірулі" })}>
              {deck.repeat === "one" ? <Repeat1 aria-hidden /> : <Repeat aria-hidden />}</button>
          </div>
          <nav className="vv-player-tools">
            {live ? null : tool("lyrics", tx({ ru: "Текст песни", en: "Lyrics", kk: "Ән мәтіні" }), Captions)}
            {tool("queue", tx({ ru: "Очередь", en: "Queue", kk: "Кезек" }), ListMusic)}
            {tool("lists", tx({ ru: "Плейлисты", en: "Playlists", kk: "Плейлисттер" }), Library)}
            {tool("sound", deck.sleep ? tx({ ru: "Звук, таймер сна включён", en: "Sound, sleep timer is on", kk: "Дыбыс, ұйқы таймері қосулы" }) : tx({ ru: "Звук и таймер сна", en: "Sound and sleep timer", kk: "Дыбыс және ұйқы таймері" }), deck.sleep ? Moon : SlidersHorizontal)}
          </nav>
        </section>
        {wide ? <aside className="vv-player-side"><PanelBody deck={deck} panel={panel} /></aside> : null}
      </main>
    </div>
  );
}

function PanelBody({ deck, panel }: { deck: Deck; panel: Deck["panel"] }) {
  if (panel === "lyrics") return <Lyrics key={deck.track!.key} track={deck.track!} />;
  if (panel === "sound") return <SoundPanel deck={deck} />;
  if (panel === "lists") return <div className="vv-lists vv-lists-dark"><MusicLists /></div>;
  return <Queue deck={deck} />;
}
