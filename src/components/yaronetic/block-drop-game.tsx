import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  Pause,
  Play,
  RotateCw,
} from "lucide-react";
import {
  blockView,
  COLS,
  ROWS,
  newBlocks,
  stepBlocks,
  type BlockMove,
  type Blocks,
} from "@/lib/games/block-drop";
import { useLang } from "@/lib/lang";

const PALETTE = [
  "bg-transparent",
  "bg-cyan-400",
  "bg-amber-400",
  "bg-violet-500",
  "bg-orange-500",
  "bg-blue-500",
  "bg-emerald-500",
  "bg-rose-500",
];
const COPY = {
  ru: {
    title: "Орбитальные блоки",
    back: "К списку игр",
    start: "Начать",
    pause: "Пауза",
    resume: "Продолжить",
    again: "Сыграть снова",
    score: "Очки",
    lines: "Линии",
    over: "Раунд завершён",
    board: "Поле орбитальных блоков",
    left: "Влево",
    right: "Вправо",
    rotate: "Повернуть",
    down: "Опустить",
    drop: "Сбросить",
    help: "Заполняйте линии падающими блоками. Стрелки двигают и вращают блок, пробел сбрасывает.",
  },
  en: {
    title: "Orbital Blocks",
    back: "Back to games",
    start: "Start",
    pause: "Pause",
    resume: "Resume",
    again: "Play again",
    score: "Score",
    lines: "Lines",
    over: "Round complete",
    board: "Orbital Blocks board",
    left: "Left",
    right: "Right",
    rotate: "Rotate",
    down: "Down",
    drop: "Drop",
    help: "Fill rows with falling blocks. Use the arrows to move and rotate; Space drops the block.",
  },
  kk: {
    title: "Орбита блоктары",
    back: "Ойындарға оралу",
    start: "Бастау",
    pause: "Кідірту",
    resume: "Жалғастыру",
    again: "Қайта ойнау",
    score: "Ұпай",
    lines: "Қатарлар",
    over: "Раунд аяқталды",
    board: "Орбита блоктарының алаңы",
    left: "Солға",
    right: "Оңға",
    rotate: "Бұру",
    down: "Төмен түсіру",
    drop: "Тастау",
    help: "Қатарларды құлаған блоктармен толтырыңыз. Көрсеткілермен жылжытып, бұрыңыз; бос орын пернесімен тастаңыз.",
  },
};
const MOVES = [
  ["left", ArrowLeft],
  ["rotate", RotateCw],
  ["right", ArrowRight],
  ["down", ArrowDown],
  ["drop", ArrowDownToLine],
] as const;
const KEYS: Partial<Record<string, BlockMove>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "rotate",
  ArrowDown: "down",
  " ": "drop",
};

export function BlockDropGame({
  onBack,
  onComplete,
}: {
  onBack: () => void;
  onComplete: (score: number) => void;
}) {
  const t = COPY[useLang()];
  const [game, setGame] = useState<Blocks | null>(null);
  const [paused, setPaused] = useState(false);
  const reported = useRef(false);
  const field = useRef<HTMLDivElement>(null);
  const running = !!game && !paused && !game.over;
  const delay = Math.max(190, 660 - Math.floor((game?.lines ?? 0) / 4) * 45);
  const act = useCallback((move: BlockMove) => {
    // Sample outside the state updater so React can replay it without changing the bag.
    const seed = Math.floor(Math.random() * 0x100000000);
    setGame((old) => {
      let rnd = seed;
      return (
        old &&
        stepBlocks(old, move, () => {
          rnd = (Math.imul(1664525, rnd) + 1013904223) >>> 0;
          return rnd / 0x100000000;
        })
      );
    });
  }, []);
  function start() {
    reported.current = false;
    setGame(newBlocks());
    setPaused(false);
  }
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => act("down"), delay);
    const pause = () => setPaused(true);
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [running, delay, act]);
  useEffect(() => {
    if (game?.over && !reported.current) {
      reported.current = true;
      onComplete(game.score);
    }
  }, [game, onComplete]);
  const shown = game ? blockView(game).flat() : Array<number>(COLS * ROWS).fill(0);
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={t.title}>
      <header className="flex items-center gap-2 px-3 pt-3">
        <button
          type="button"
          aria-label={t.back}
          onClick={onBack}
          className="press grid size-11 place-items-center rounded-2xl text-muted"
        >
          <ChevronLeft className="size-4" />
        </button>
        <h2 className="flex-1 font-serif text-2xl">{t.title}</h2>
        {running && (
          <button
            type="button"
            aria-label={t.pause}
            onClick={() => setPaused(true)}
            className="press grid size-11 place-items-center rounded-xl border border-line"
          >
            <Pause className="size-4" />
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-2">
        <div className="mx-auto max-w-sm">
          <p className="mb-3 text-sm text-muted">{t.help}</p>
          <div className="mb-2 flex justify-between text-sm tabular-nums">
            <span>
              {t.score}: {game?.score ?? 0}
            </span>
            <span>
              {t.lines}: {game?.lines ?? 0}
            </span>
          </div>
          <div
            className="relative mx-auto w-full max-w-[15rem] rounded-xl border border-line bg-subtle p-1.5 focus-visible:outline-2 focus-visible:outline-offset-2"
            ref={field}
            tabIndex={0}
            aria-label={t.board}
            onKeyDown={(event) => {
              if (!running) return;
              const move = KEYS[event.key];
              if (!move || (event.key === " " && event.target !== event.currentTarget)) return;
              event.preventDefault();
              act(move);
            }}
          >
            <div
              className="grid gap-px"
              style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}
              aria-hidden
            >
              {shown.map((color, i) => (
                <span
                  key={i}
                  className={`aspect-square rounded-[18%] border border-line/40 ${PALETTE[color]}`}
                />
              ))}
            </div>
            {!running && (
              <div className="absolute inset-0 grid place-items-center rounded-xl bg-background/85">
                <div className="text-center">
                  {game?.over && (
                    <p className="mb-2 text-sm font-semibold" role="status">
                      {t.over}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (paused) setPaused(false);
                      else start();
                      field.current?.focus();
                    }}
                    className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-background px-3 text-sm"
                  >
                    <Play className="size-4" /> {paused ? t.resume : game?.over ? t.again : t.start}
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="mt-3 grid grid-cols-5 gap-1.5">
            {MOVES.map(([move, Icon]) => (
              <button
                key={move}
                type="button"
                aria-label={t[move]}
                title={t[move]}
                disabled={!running}
                onClick={() => act(move)}
                className="press grid min-h-11 place-items-center rounded-xl border border-line bg-subtle disabled:opacity-35"
              >
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
