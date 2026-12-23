import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, Flag, Flower2, Leaf, Moon, Pause, Play, RotateCw, Sparkles, Sun } from "lucide-react";
import { blockHints, blockView, COLS } from "@/lib/games/block-drop";
import { GARDEN_WIDTH } from "@/lib/games/garden";
import { MINE_WIDTH, MINES, type RunGame, type RunState } from "@/lib/games/run";
import { SLIDE_SIDE } from "@/lib/games/slide-puzzle";
import { haptic } from "@/lib/haptic";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

export type BoardProps<G extends RunGame> = { state: RunState[G]; live: boolean; play: (move: string) => boolean };
const pair = (n: number) => String(n).padStart(2, "0");
const typing = (event: KeyboardEvent) => event.altKey || event.ctrlKey || event.metaKey || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement | null)?.tagName ?? "");

function useKeys(live: boolean, keys: Record<string, string>, act: (move: string) => void) {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    if (!live) return;
    const onKey = (event: KeyboardEvent) => {
      const move = keys[event.key];
      if (!move || typing(event)) return;
      // Space and Enter keep working for a focused button.
      if (event.key === " " && event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      latest.current(move);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, keys]);
}

function useSwipePad(act: (move: string) => void, tap?: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    style: { touchAction: "none" as const },
    onPointerDown(event: React.PointerEvent<HTMLElement>) {
      from.current = { x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerUp(event: React.PointerEvent<HTMLElement>) {
      const start = from.current;
      from.current = null;
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) { tap?.(); return; }
      act(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "r" : "l") : dy > 0 ? "d" : "u");
    },
    onPointerCancel() { from.current = null; },
  };
}

function usePause(live: boolean) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!live) { setPaused(false); return; }
    const pause = () => setPaused(true);
    const hidden = () => { if (document.hidden) pause(); };
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("blur", pause); document.removeEventListener("visibilitychange", hidden); };
  }, [live]);
  return [paused, setPaused] as const;
}

function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  const tx = useTx();
  return <button type="button" className="press mx-auto mt-3 flex min-h-11 items-center gap-2 rounded-2xl border border-line px-4 text-sm" onClick={onToggle}>
    {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
    {paused ? tx({ ru: "Продолжить", en: "Resume", kk: "Жалғастыру" }) : tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" })}
  </button>;
}

const ARROWS = { ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r" };

function Pad({ live, act }: { live: boolean; act: (move: string) => void }) {
  const tx = useTx();
  const keys = [
    ["l", ArrowLeft, tx({ ru: "Влево", en: "Left", kk: "Солға" })], ["u", ArrowUp, tx({ ru: "Вверх", en: "Up", kk: "Жоғары" })],
    ["d", ArrowDown, tx({ ru: "Вниз", en: "Down", kk: "Төмен" })], ["r", ArrowRight, tx({ ru: "Вправо", en: "Right", kk: "Оңға" })],
  ] as const;
  return <div className="mt-3 grid grid-cols-4 gap-2">{keys.map(([move, Icon, label]) => (
    <button key={move} type="button" disabled={!live} aria-label={label} className="press grid min-h-12 place-items-center rounded-2xl border border-line bg-elev disabled:opacity-40" onClick={() => act(move)}><Icon className="size-5" aria-hidden /></button>
  ))}</div>;
}

const TURN: Record<string, string> = { up: "u", down: "d", left: "l", right: "r" };

export function SnakeBoard({ state, live, play }: BoardProps<"snake">) {
  const tx = useTx();
  const [paused, setPaused] = usePause(live);
  // Two quick turns in one tick are both kept, so sharp corners do not eat a swipe.
  const turns = useRef<string[]>([]);
  const step = useRef(() => {});
  step.current = () => {
    const before = state.apples;
    if (play(turns.current.shift() ?? TURN[state.dir]!) && before !== state.apples) haptic("light");
  };
  const running = live && !paused;
  const pace = Math.max(90, 165 - state.apples * 3);
  useEffect(() => { if (!live) turns.current = []; }, [live]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => step.current(), pace);
    return () => window.clearInterval(timer);
  }, [running, pace]);
  const aim = (move: string) => { if (running && turns.current.length < 2) turns.current.push(move); };
  useKeys(running, ARROWS, aim);
  const pad = useSwipePad(aim);
  const head = state.body[0]!;
  const look = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[state.dir];
  return <>
    <div {...pad} className="ar-board">
      <svg viewBox={`0 0 ${state.w} ${state.h}`} className="block w-full" role="img" aria-label={tx({ ru: `Змейка, яблок: ${state.apples}`, en: `Snake, apples: ${state.apples}`, kk: `Жылан, алма: ${state.apples}` })}>
        <defs><pattern id="snake-field" width="2" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" className="fill-line" opacity=".35" /><rect x="1" y="1" width="1" height="1" className="fill-line" opacity=".35" /></pattern></defs>
        <rect width={state.w} height={state.h} rx=".5" fill="url(#snake-field)" />
        <circle cx={state.apple.x + 0.5} cy={state.apple.y + 0.55} r=".36" className="fill-danger" />
        <path d={`M${state.apple.x + 0.5} ${state.apple.y + 0.24}q.05-.2.26-.2`} className="stroke-ok" strokeWidth=".1" fill="none" strokeLinecap="round" />
        <polyline points={state.body.map((at) => `${at.x + 0.5},${at.y + 0.5}`).join(" ")} fill="none" className={state.dead ? "stroke-muted" : "stroke-accent"} strokeWidth=".74" strokeLinecap="round" strokeLinejoin="round" />
        {[-1, 1].map((side) => <circle key={side} cx={head.x + 0.5 + look[0]! * 0.14 + look[1]! * 0.17 * side} cy={head.y + 0.5 + look[1]! * 0.14 + look[0]! * 0.17 * side} r=".09" className="fill-accent-fg" />)}
      </svg>
    </div>
    <Pad live={running} act={aim} />
    {live ? <PauseButton paused={paused} onToggle={() => setPaused(!paused)} /> : null}
  </>;
}

export function TilesBoard({ state, live, play }: BoardProps<"tiles">) {
  const tx = useTx();
  const act = (move: string) => { if (live && play(move)) haptic("selection"); };
  useKeys(live, ARROWS, act);
  const pad = useSwipePad(act);
  return <>
    <div {...pad} data-game-board="tiles" className="ar-board puzzle-board grid grid-cols-4 gap-2" role="img" aria-label={tx({ ru: "Поле 2048", en: "2048 board", kk: "2048 алаңы" })}>
      {state.board.map((n, i) => <div key={i} className="tile-number grid aspect-square min-w-0 place-items-center rounded-2xl font-semibold tabular-nums" data-level={n ? Math.min(11, Math.log2(n)) : 0} style={{ fontSize: n >= 1024 ? "clamp(16px,5vw,25px)" : "clamp(22px,7vw,34px)" }}>{n || ""}</div>)}
    </div>
    <Pad live={live} act={act} />
  </>;
}

const PLANTS = [Sun, Leaf, Flower2, Moon, Sparkles] as const;
const PLANT_COLORS = [
  "border-amber-400/50 bg-amber-600/15 text-amber-200 [.light_&]:text-amber-800",
  "border-emerald-400/50 bg-emerald-600/15 text-emerald-200 [.light_&]:text-emerald-800",
  "border-pink-400/50 bg-pink-600/15 text-pink-200 [.light_&]:text-pink-800",
  "border-blue-400/50 bg-blue-600/15 text-blue-200 [.light_&]:text-blue-800",
  "border-violet-400/50 bg-violet-600/15 text-violet-200 [.light_&]:text-violet-800",
] as const;

export function GardenBoard({ state, live, play }: BoardProps<"garden">) {
  const tx = useTx();
  const [picked, setPicked] = useState<number | null>(null);
  const [miss, setMiss] = useState(false);
  const from = useRef<{ x: number; y: number; at: number } | null>(null);
  const names = [tx({ ru: "Солнце", en: "Sun", kk: "Күн" }), tx({ ru: "Лист", en: "Leaf", kk: "Жапырақ" }), tx({ ru: "Цветок", en: "Flower", kk: "Гүл" }), tx({ ru: "Луна", en: "Moon", kk: "Ай" }), tx({ ru: "Звезда", en: "Star", kk: "Жұлдыз" })];
  useEffect(() => { setPicked(null); setMiss(false); }, [live]);
  function swap(a: number, b: number) {
    setPicked(null);
    const good = play(pair(a) + pair(b));
    setMiss(!good);
    haptic(good ? "light" : "warning");
  }
  function select(at: number) {
    if (!live) return;
    if (picked === null || picked === at) { setPicked(picked === at ? null : at); setMiss(false); return; }
    const near = Math.abs((picked % GARDEN_WIDTH) - (at % GARDEN_WIDTH)) + Math.abs(Math.floor(picked / GARDEN_WIDTH) - Math.floor(at / GARDEN_WIDTH)) === 1;
    if (near) swap(picked, at); else setPicked(at);
  }
  return <>
    <div data-game-board="garden" className="ar-board grid grid-cols-6 gap-1 sm:gap-2" style={{ touchAction: "none" }}
      onPointerDown={(event) => { const node = (event.target as Element).closest<HTMLElement>("[data-at]"); from.current = node ? { x: event.clientX, y: event.clientY, at: Number(node.dataset.at) } : null; }}
      onPointerUp={(event) => {
        const start = from.current;
        from.current = null;
        if (!start || !live) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) { select(start.at); return; }
        const col = start.at % GARDEN_WIDTH;
        const to = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? (col < GARDEN_WIDTH - 1 ? start.at + 1 : -1) : col ? start.at - 1 : -1) : start.at + (dy > 0 ? GARDEN_WIDTH : -GARDEN_WIDTH);
        if (to >= 0 && to < GARDEN_WIDTH ** 2) swap(start.at, to);
      }}>
      {state.board.map((piece, i) => {
        const Plant = PLANTS[piece]!;
        return <button key={i} type="button" data-at={i} data-garden-piece={piece} aria-pressed={picked === i} disabled={!live} aria-label={`${Math.floor(i / GARDEN_WIDTH) + 1}:${(i % GARDEN_WIDTH) + 1} · ${names[piece]}`}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(i); } }}
          className={cn("press grid aspect-square min-w-0 place-items-center rounded-xl border", PLANT_COLORS[piece], picked === i && "ring-2 ring-inset ring-accent")}><Plant aria-hidden="true" className="size-[57%] max-h-7 max-w-7" /></button>;
      })}
    </div>
    <p className="mt-2 min-h-5 text-center text-sm text-muted" role="status">{miss ? tx({ ru: "Этот обмен не собирает ряд.", en: "That swap makes no line.", kk: "Бұл ауыстыру қатар жинамайды." }) : live ? tx({ ru: `Ходов осталось: ${state.moves}`, en: `Moves left: ${state.moves}`, kk: `Қалған жүріс: ${state.moves}` }) : ""}</p>
  </>;
}

const BLOCK_COLORS = ["", "bg-cyan-400", "bg-amber-400", "bg-violet-500", "bg-orange-500", "bg-blue-500", "bg-emerald-500", "bg-rose-500"];
const BLOCK_KEYS = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "t", ArrowDown: "d", " ": "p" };

export function BlocksBoard({ state, live, play }: BoardProps<"blocks">) {
  const tx = useTx();
  const [paused, setPaused] = usePause(live);
  const running = live && !paused;
  const act = (move: string) => { if (running && play(move) && move === "p") haptic("light"); };
  const latest = useRef(act);
  latest.current = act;
  const pace = Math.max(190, 660 - Math.floor(state.lines / 4) * 45);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => latest.current("d"), pace);
    return () => window.clearInterval(timer);
  }, [running, pace]);
  useKeys(running, BLOCK_KEYS, act);
  const pad = useSwipePad((move) => act({ l: "l", r: "r", d: "p", u: "t" }[move]!), () => act("t"));
  const { ghost, next } = blockHints(state);
  const shadow = new Set(ghost);
  const moves = [
    ["l", ArrowLeft, tx({ ru: "Влево", en: "Left", kk: "Солға" })], ["t", RotateCw, tx({ ru: "Повернуть", en: "Rotate", kk: "Бұру" })],
    ["r", ArrowRight, tx({ ru: "Вправо", en: "Right", kk: "Оңға" })], ["d", ArrowDown, tx({ ru: "Опустить", en: "Down", kk: "Төмен түсіру" })],
    ["p", ArrowDownToLine, tx({ ru: "Сбросить", en: "Drop", kk: "Тастау" })],
  ] as const;
  return <>
    <div className="flex items-start justify-center gap-3">
      <div {...pad} className="ar-board min-w-0 max-w-[14rem] flex-1" role="img" aria-label={tx({ ru: "Поле блоков", en: "Blocks board", kk: "Блоктар алаңы" })}>
        <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}>
          {blockView(state).flat().map((color, i) => <span key={i} className={cn("aspect-square rounded-[18%]", color ? BLOCK_COLORS[color] : shadow.has(i) ? "border-2 border-accent/60" : "border border-line/40")} />)}
        </div>
      </div>
      <div className="w-16 shrink-0 text-center text-xs text-muted">
        <p>{tx({ ru: "Дальше", en: "Next", kk: "Келесі" })}</p>
        <div className="mt-1 grid min-h-14 place-items-center rounded-2xl border border-line bg-elev p-2">
          {next ? <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${next[0]!.length}, .7rem)` }}>{next.flat().map((on, i) => <span key={i} className={cn("aspect-square rounded-[18%]", on && "bg-accent")} />)}</div> : "?"}
        </div>
        <p className="mt-3">{tx({ ru: "Линии", en: "Lines", kk: "Қатарлар" })}</p>
        <p className="text-base font-semibold text-fg tabular-nums">{state.lines}</p>
      </div>
    </div>
    <div className="mt-3 grid grid-cols-5 gap-1.5">{moves.map(([move, Icon, label]) => <button key={move} type="button" aria-label={label} disabled={!running} onClick={() => act(move)} className="press grid min-h-12 place-items-center rounded-2xl border border-line bg-elev disabled:opacity-40"><Icon className="size-5" aria-hidden /></button>)}</div>
    {live ? <PauseButton paused={paused} onToggle={() => setPaused(!paused)} /> : null}
  </>;
}

const DIGITS = ["", "text-accent", "text-ok", "text-danger", "text-[var(--warn)]", "text-danger", "text-danger", "text-danger", "text-danger"];

export function MineBoard({ state, live, play }: BoardProps<"mine">) {
  const tx = useTx();
  const [flags, setFlags] = useState(false);
  const hold = useRef(0);
  const held = useRef(false);
  const from = useRef({ x: 0, y: 0 });
  const clear = () => { window.clearTimeout(hold.current); hold.current = 0; };
  useEffect(() => clear, []);
  const flag = (i: number) => { if (live && play(`f${pair(i)}`)) haptic("medium"); };
  return <>
    <div className="ar-board grid grid-cols-9 gap-1">
      {state.cells.map((cell, i) => <button key={i} type="button" disabled={!live}
        aria-label={`${Math.floor(i / MINE_WIDTH) + 1}:${(i % MINE_WIDTH) + 1} · ${cell.flag ? tx({ ru: "флажок", en: "flag", kk: "жалауша" }) : cell.open ? (cell.mine ? tx({ ru: "мина", en: "mine", kk: "мина" }) : String(cell.n || tx({ ru: "пусто", en: "empty", kk: "бос" }))) : tx({ ru: "закрыто", en: "closed", kk: "жабық" })}`}
        className={cn("mine-cell grid aspect-square min-w-0 place-items-center rounded-lg text-sm font-semibold tabular-nums", cell.open ? (cell.mine ? "bg-danger text-white" : cn("bg-bg", DIGITS[cell.n])) : "bg-line-strong/50")}
        onContextMenu={(event) => { event.preventDefault(); flag(i); }}
        onPointerDown={(event) => { held.current = false; from.current = { x: event.clientX, y: event.clientY }; clear(); hold.current = window.setTimeout(() => { hold.current = 0; held.current = true; flag(i); }, 380); }}
        onPointerMove={(event) => { if (hold.current && Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > 10) clear(); }}
        onPointerUp={clear} onPointerCancel={clear} onPointerLeave={clear}
        onClick={() => { if (held.current) { held.current = false; return; } if (flags || cell.flag) flag(i); else if (live) play(`o${pair(i)}`); }}>
        {cell.flag && !cell.open ? <Flag className="size-3.5 text-accent" aria-hidden /> : cell.open ? (cell.mine ? "•" : cell.n || null) : null}
      </button>)}
    </div>
    <div className="mt-3 flex items-center justify-between gap-2 text-sm">
      <span className="text-muted">{tx({ ru: "Мин осталось", en: "Mines left", kk: "Қалған мина" })}: <b className="text-fg tabular-nums">{Math.max(0, MINES - state.cells.filter((cell) => cell.flag).length)}</b></span>
      <button type="button" aria-pressed={flags} className={cn("press inline-flex min-h-11 items-center gap-1.5 rounded-2xl border px-4", flags ? "border-accent bg-accent text-accent-fg" : "border-line")} onClick={() => setFlags(!flags)}><Flag className="size-4" aria-hidden />{tx({ ru: "Флажок", en: "Flag", kk: "Жалауша" })}</button>
    </div>
  </>;
}

const SLIDE_KEYS = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "u", ArrowDown: "d" };

export function SlideBoard({ state, live, play }: BoardProps<"slide">) {
  const tx = useTx();
  const move = (at: number) => { if (live && play(pair(at))) haptic("selection"); };
  // The arrow moves a tile, the way a finger would.
  useKeys(live, SLIDE_KEYS, (way) => {
    const gap = state.board.indexOf(0);
    const col = gap % SLIDE_SIDE;
    const at = way === "l" ? (col < SLIDE_SIDE - 1 ? gap + 1 : -1) : way === "r" ? (col ? gap - 1 : -1) : way === "u" ? gap + SLIDE_SIDE : gap - SLIDE_SIDE;
    if (at >= 0 && at < SLIDE_SIDE ** 2) move(at);
  });
  return <>
    <div className="ar-board mx-auto grid max-w-xs grid-cols-4 gap-1.5">
      {state.board.map((tile, i) => tile
        ? <button key={tile} type="button" disabled={!live} onClick={() => move(i)} className={cn("press aspect-square min-w-0 rounded-2xl border border-line bg-elev text-xl font-semibold tabular-nums", tile === i + 1 ? "text-accent" : "text-fg")}>{tile}</button>
        : <span key="gap" className="aspect-square rounded-2xl border border-dashed border-line" aria-label={tx({ ru: "Пустая клетка", en: "Empty square", kk: "Бос ұяшық" })} />)}
    </div>
    <p className="mt-2 text-center text-sm text-muted tabular-nums">{tx({ ru: "Ходы", en: "Moves", kk: "Жүрістер" })}: {state.moves}</p>
  </>;
}
