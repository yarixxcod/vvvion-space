import { useRef, useState } from "react";
import { ChevronLeft, RotateCcw } from "lucide-react";
import {
  newSlidePuzzle,
  SLIDE_GOAL,
  SLIDE_SIDE,
  slideScore,
  slideSolved,
  slideTile,
} from "@/lib/games/slide-puzzle";
import { useLang } from "@/lib/lang";

const TEXT = {
  ru: {
    title: "Пятнашки",
    back: "К списку игр",
    help: "Соберите числа от 1 до 15 по порядку. Нажимайте на плитки рядом с пустой клеткой или двигайте её стрелками.",
    start: "Перемешать и начать",
    restart: "Перемешать заново",
    moves: "Ходы",
    score: "Очки",
    won: "Головоломка собрана!",
    empty: "Пустая клетка",
  },
  en: {
    title: "15 Puzzle",
    back: "Back to games",
    help: "Put tiles 1 through 15 in order. Tap a tile next to the gap or use the arrow keys to move the gap.",
    start: "Shuffle and play",
    restart: "Shuffle again",
    moves: "Moves",
    score: "Score",
    won: "Puzzle solved!",
    empty: "Empty square",
  },
  kk: {
    title: "Он бес",
    back: "Ойындарға оралу",
    help: "1-ден 15-ке дейінгі сандарды ретімен қойыңыз. Бос ұяшықтың жанындағы тасты басыңыз немесе көрсеткі пернелерін пайдаланыңыз.",
    start: "Араластырып бастау",
    restart: "Қайта араластыру",
    moves: "Жүрістер",
    score: "Ұпай",
    won: "Жұмбақ шешілді!",
    empty: "Бос ұяшық",
  },
};
type Round = { board: readonly number[]; moves: number; over: boolean };

export function SlidePuzzleGame({
  onBack,
  onComplete,
}: {
  onBack: () => void;
  onComplete: (score: number) => void;
}) {
  const t = TEXT[useLang()];
  const [round, setRound] = useState<Round | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const board = round?.board ?? SLIDE_GOAL;
  const empty = board.indexOf(0);
  const start = () => {
    setRound({ board: newSlidePuzzle(), moves: 0, over: false });
    field.current?.focus();
  };
  const move = (index: number) => {
    if (!round || round.over) return;
    const next = slideTile(board, index);
    if (next === board) return;
    const moves = round.moves + 1;
    const over = slideSolved(next);
    setRound({ board: next, moves, over });
    if (over) onComplete(slideScore(moves));
  };
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={t.title}>
      <header className="flex items-center gap-2 px-3 pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.back}
          className="press grid size-11 place-items-center rounded-2xl text-muted"
        >
          <ChevronLeft className="size-4" />
        </button>
        <h2 className="flex-1 font-serif text-2xl">{t.title}</h2>
        {round && (
          <button
            type="button"
            onClick={start}
            title={t.restart}
            aria-label={t.restart}
            className="press grid size-11 place-items-center rounded-xl border border-line"
          >
            <RotateCcw className="size-4" />
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <div className="mx-auto max-w-xs">
          <p className="mb-3 text-sm text-muted">{t.help}</p>
          <div className="relative">
            <div
              className="grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-subtle p-2"
              ref={field}
              tabIndex={0}
              aria-label={t.title}
              onKeyDown={(event) => {
                if (!round || round.over) return;
                let index = -1;
                switch (event.key) {
                  case "ArrowLeft":
                    if (empty % SLIDE_SIDE > 0) index = empty - 1;
                    break;
                  case "ArrowRight":
                    if (empty % SLIDE_SIDE < SLIDE_SIDE - 1) index = empty + 1;
                    break;
                  case "ArrowUp":
                    index = empty - SLIDE_SIDE;
                    break;
                  case "ArrowDown":
                    index = empty + SLIDE_SIDE;
                    break;
                  default:
                    return;
                }
                event.preventDefault();
                move(index);
              }}
            >
              {board.map((tile, index) =>
                tile ? (
                  <button
                    key={tile}
                    type="button"
                    disabled={!round}
                    aria-disabled={round?.over}
                    onClick={() => move(index)}
                    className={`press aspect-square min-w-0 rounded-xl border border-line bg-background text-xl font-semibold tabular-nums ${tile === index + 1 ? "text-foreground" : "text-muted"}`}
                  >
                    {tile}
                  </button>
                ) : (
                  <span
                    key="gap"
                    className="aspect-square rounded-xl border border-dashed border-line"
                    aria-label={t.empty}
                  />
                ),
              )}
            </div>
            {!round && (
              <div className="absolute inset-0 grid place-items-center rounded-2xl bg-background/80">
                <button
                  type="button"
                  onClick={start}
                  className="press min-h-11 rounded-xl border border-line bg-background px-4 font-medium"
                >
                  {t.start}
                </button>
              </div>
            )}
          </div>
          {round && (
            <p
              className="mt-3 text-center text-sm tabular-nums"
              role={round.over ? "status" : undefined}
            >
              {round.over ? `${t.won} ${t.score}: ${slideScore(round.moves)} · ` : ""}
              {t.moves}: {round.moves}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
