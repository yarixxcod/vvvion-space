import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  Flame,
  Gem,
  Heart,
  Leaf,
  Moon,
  Music,
  RotateCw,
  Sparkles,
  Sun,
  Trophy,
} from "lucide-react";
import {
  newLights,
  shuffledPairs,
  toggleLights,
} from "@/lib/games/puzzles";
import { useTx } from "@/lib/lang";
const SYMBOLS = [Gem, Heart, Leaf, Moon, Music, Sparkles, Sun, Flame];
function Shell({
  title,
  help,
  onBack,
  onRestart,
  children,
  score,
}: {
  title: string;
  help: string;
  onBack: () => void;
  onRestart: () => void;
  children: ReactNode;
  score: ReactNode;
}) {
  const tx = useTx();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 px-3 pt-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={tx({ ru: "К списку игр", en: "Back to games", kk: "Ойындар тізіміне" })}
          className="press grid size-11 shrink-0 place-items-center rounded-2xl text-muted"
        >
          <ChevronLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-2xl">{title}</h2>
          <p className="text-xs text-muted">{tx({ ru: "Тренировка · без выплат", en: "Practice · no prizes", kk: "Жаттығу · сыйақысыз" })}</p>
        </div>
        <button
          type="button"
          onClick={onRestart}
          className="press inline-flex min-h-11 items-center gap-1 rounded-xl border border-line px-3 text-xs"
        >
          <RotateCw className="size-3.5" />
          {tx({ ru: "Новая", en: "New", kk: "Жаңа" })}
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-md">
          <p className="mb-3 text-sm leading-relaxed text-muted">{help}</p>
          <div className="mb-4 flex items-center justify-between rounded-2xl border border-line bg-subtle px-4 py-3 text-sm tabular-nums">
            {score}
          </div>
          {children}
          <p className="mt-4 text-center text-xs text-faint">
            {tx({ ru: "Игра бесплатная. Баланс вублей не меняется. Рекорд хранится на этом устройстве.", en: "The game is free. Your Vubli balance does not change. The record stays on this device.", kk: "Ойын тегін. Вубль балансы өзгермейді. Рекорд осы құрылғыда сақталады." })}
          </p>
        </div>
      </div>
    </div>
  );
}
function Record({ name, score, lower = false }: { name: string; score: number; lower?: boolean }) {
  const tx = useTx();
  const [best, setBest] = useState(0);
  useEffect(() => {
    try {
      const n = Number(localStorage.getItem(`vvvion.game.${name}.best`));
      if (Number.isFinite(n) && n >= 0) setBest(n);
    } catch { /* Browser storage may be unavailable. */ }
  }, [name]);
  useEffect(() => {
    if (score > 0 && (!best || (lower ? score < best : score > best))) {
      setBest(score);
      try {
        localStorage.setItem(`vvvion.game.${name}.best`, String(score));
      } catch { /* Browser storage may be unavailable. */ }
    }
  }, [score, best, lower, name]);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <Trophy className="size-3.5" />
      {tx({ ru: "Рекорд", en: "Best", kk: "Рекорд" })} {best || "—"}
    </span>
  );
}
export function MemoryGame({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const [cards, setCards] = useState(() => Array.from({ length: 16 }, (_, i) => i % 8));
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const lock = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setCards(shuffledPairs());
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const restart = () => {
    if (timer.current) clearTimeout(timer.current);
    lock.current = false;
    setCards(shuffledPairs());
    setOpen([]);
    setMatched([]);
    setMoves(0);
  };
  function pick(i: number) {
    if (lock.current || open.includes(i) || matched.includes(cards[i])) return;
    if (!open.length) {
      setOpen([i]);
      return;
    }
    const prev = open[0];
    setMoves((n) => n + 1);
    setOpen([prev, i]);
    if (cards[prev] === cards[i]) {
      setMatched((m) => [...m, cards[i]]);
      setOpen([]);
    } else {
      lock.current = true;
      timer.current = setTimeout(() => {
        setOpen([]);
        lock.current = false;
      }, 750);
    }
  }
  const won = matched.length === 8;
  return (
    <Shell
      title={tx({ ru: "Созвездия памяти", en: "Memory Stars", kk: "Жад жұлдыздары" })}
      help={tx({ ru: "Найдите восемь пар символов. Открывайте по две карточки и запоминайте их расположение.", en: "Find eight pairs. Open two cards at a time and remember where they lie.", kk: "Сегіз жұпты табыңыз. Екі картадан ашып, орнын есте сақтаңыз." })}
      onBack={onBack}
      onRestart={restart}
      score={
        <>
          <span>
            {tx({ ru: "Пары", en: "Pairs", kk: "Жұп" })} {matched.length}/8 · {tx({ ru: "Ходы", en: "Moves", kk: "Жүріс" })} {moves}
          </span>
          <Record name="memory" score={won ? moves : 0} lower />
        </>
      }
    >
      <div data-game-board="memory" className="grid grid-cols-4 gap-2">
        {cards.map((symbol, i) => {
          const face = open.includes(i) || matched.includes(symbol),
            Icon = SYMBOLS[symbol];
          return (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              disabled={matched.includes(symbol)}
              aria-label={face ? tx({ ru: `Карта ${i + 1}, символ ${symbol + 1}`, en: `Card ${i + 1}, sign ${symbol + 1}`, kk: `${i + 1}-карта, ${symbol + 1}-белгі` }) : tx({ ru: `Карта ${i + 1}, закрыта`, en: `Card ${i + 1}, closed`, kk: `${i + 1}-карта, жабық` })}
              aria-pressed={face}
              className={`memory-card press grid aspect-square min-w-0 place-items-center rounded-2xl border ${face ? "border-accent/50 bg-accent/10 text-fg" : "border-line bg-subtle text-muted"}`}
            >
              {face ? <Icon className="size-8" /> : <Sparkles className="size-5 opacity-40" />}
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-center text-sm" role="status">
        {won ? tx({ ru: `Все пары найдены! Ходов: ${moves}`, en: `All pairs found! Moves: ${moves}`, kk: `Барлық жұп табылды! Жүріс: ${moves}` }) : ""}
      </p>
    </Shell>
  );
}
export function LightsGame({ onBack }: { onBack: () => void }) {
  const tx = useTx();
  const [board, setBoard] = useState(() => toggleLights(Array(25).fill(false), 12));
  const [moves, setMoves] = useState(0);
  useEffect(() => {
    setBoard(newLights());
  }, []);
  const won = !board.some(Boolean);
  return (
    <Shell
      title={tx({ ru: "Погаси звёзды", en: "Lights Out", kk: "Жұлдыздарды сөндір" })}
      help={tx({ ru: "Погасите все огни. Нажатие переключает выбранную клетку и её соседей сверху, снизу, слева и справа. Каждое поле решаемо.", en: "Put out every light. A tap switches the cell and its neighbours above, below, left and right. Every board can be solved.", kk: "Барлық шамды сөндіріңіз. Басу ұяшықты және төрт көршісін ауыстырады. Әр алаңның шешімі бар." })}
      onBack={onBack}
      onRestart={() => {
        setBoard(newLights());
        setMoves(0);
      }}
      score={
        <>
          <span>
            {tx({ ru: "Ходы", en: "Moves", kk: "Жүріс" })} {moves} · {tx({ ru: "Горит", en: "Lit", kk: "Жанып тұр" })} {board.filter(Boolean).length}
          </span>
          <Record name="lights" score={won ? moves : 0} lower />
        </>
      }
    >
      <div
        data-game-board="lights"
        className="grid grid-cols-5 gap-2 rounded-3xl border border-line bg-subtle p-3"
      >
        {board.map((on, i) => (
          <button
            key={i}
            type="button"
            aria-label={tx({ ru: `Ряд ${Math.floor(i / 5) + 1}, клетка ${(i % 5) + 1}`, en: `Row ${Math.floor(i / 5) + 1}, cell ${(i % 5) + 1}`, kk: `${Math.floor(i / 5) + 1}-қатар, ${(i % 5) + 1}-ұяшық` })}
            aria-pressed={on}
            disabled={won}
            className={`light-cell press grid aspect-square min-w-0 place-items-center rounded-xl border ${on ? "is-on" : "border-line bg-elev text-faint"}`}
            onClick={() => {
              setBoard((b) => toggleLights(b, i));
              setMoves((n) => n + 1);
            }}
          >
            <Sun className="size-5" />
          </button>
        ))}
      </div>
      <p className="mt-4 text-center text-sm" role="status">
        {won ? tx({ ru: `Все звёзды погашены! Ходов: ${moves}`, en: `Every star is out! Moves: ${moves}`, kk: `Барлық жұлдыз сөнді! Жүріс: ${moves}` }) : ""}
      </p>
    </Shell>
  );
}
