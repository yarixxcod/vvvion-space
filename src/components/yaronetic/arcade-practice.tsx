import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Flower2, Leaf, Moon, RotateCw, Sparkles, Sun, Trophy } from "lucide-react";
import { useLang } from "@/lib/lang";
import type { Lang } from "@/lib/i18n";
import { GARDEN_TURNS, GARDEN_WIDTH, newGarden, playGarden } from "@/lib/games/arcade";

const copy = {
  ru: {
    back: "К списку игр",
    reset: "Новая",
    score: "Очки",
    finish: "Раунд завершён",
    free: "Бесплатно · очки на этом устройстве, без выплат",
    garden: "Звёздный сад",
    gardenHelp:
      "Выбирайте соседние фишки, чтобы собрать три или больше в ряд. У вас 12 удачных ходов.",
    move: "Ходов осталось",
    noMatch: "Этот обмен не собирает ряд.",
    best: "Результат",
    flowers: ["Солнце", "Лист", "Цветок", "Луна", "Звезда"],
    quiz: "Космоквиз",
    quizHelp: "Восемь вопросов о Земле и космосе. За верный ответ — одно очко.",
    question: "Вопрос",
    correct: "Верно!",
    wrong: "Правильный ответ",
    next: "Дальше",
    result: "К результату",
  },
  en: {
    back: "Back to games",
    reset: "New round",
    score: "Score",
    finish: "Round complete",
    free: "Free to play · on-device points, no payouts",
    garden: "Star Garden",
    gardenHelp:
      "Swap neighboring pieces to make a line of at least three. You have 12 successful moves.",
    move: "Moves left",
    noMatch: "That swap doesn't form a line.",
    best: "Result",
    flowers: ["Sun", "Leaf", "Flower", "Moon", "Star"],
    quiz: "Space Quiz",
    quizHelp: "Eight questions about Earth and space. Every correct answer is worth one point.",
    question: "Question",
    correct: "Correct!",
    wrong: "Correct answer",
    next: "Next",
    result: "See result",
  },
  kk: {
    back: "Ойындар тізіміне",
    reset: "Жаңа кезең",
    score: "Ұпай",
    finish: "Кезең аяқталды",
    free: "Тегін · ұпай осы құрылғыда сақталады, төлем жоқ",
    garden: "Жұлдызды бақ",
    gardenHelp:
      "Бір қатарға үш не одан көп белгі жинау үшін көрші белгілерді ауыстырыңыз. 12 сәтті жүріс беріледі.",
    move: "Қалған жүріс",
    noMatch: "Ауыстырғанда қатар шықпады.",
    best: "Нәтиже",
    flowers: ["Күн", "Жапырақ", "Гүл", "Ай", "Жұлдыз"],
    quiz: "Ғарыш викторинасы",
    quizHelp: "Жер мен ғарыш туралы сегіз сұрақ. Дұрыс жауапқа бір ұпай.",
    question: "Сұрақ",
    correct: "Дұрыс!",
    wrong: "Дұрыс жауап",
    next: "Келесі",
    result: "Нәтижені көру",
  },
} as const;

type PracticeProps = { onBack: () => void; onComplete: (score: number) => void };

function Frame({
  title,
  instructions,
  children,
  onBack,
  onRestart,
}: {
  title: string;
  instructions: string;
  children: ReactNode;
  onBack: () => void;
  onRestart: () => void;
}) {
  const s = copy[useLang()];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={s.back}
          className="press grid size-11 shrink-0 place-items-center rounded-2xl bg-elev"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </button>
        <h2 className="min-w-0 flex-1 break-words font-serif text-xl">{title}</h2>
        <button
          type="button"
          onClick={onRestart}
          className="press inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-line px-2.5 text-xs"
        >
          <RotateCw aria-hidden="true" className="size-3.5" />
          {s.reset}
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-md">
          <p className="mb-3 text-sm leading-relaxed text-muted">{instructions}</p>
          {children}
          <p className="mt-4 text-center text-xs text-muted">{s.free}</p>
        </div>
      </div>
    </div>
  );
}

const PLANTS = [Sun, Leaf, Flower2, Moon, Sparkles] as const;
const GARDEN_COLORS = [
  "border-amber-400/50 bg-amber-600/15 text-amber-200 [.light_&]:text-amber-800",
  "border-emerald-400/50 bg-emerald-600/15 text-emerald-200 [.light_&]:text-emerald-800",
  "border-pink-400/50 bg-pink-600/15 text-pink-200 [.light_&]:text-pink-800",
  "border-blue-400/50 bg-blue-600/15 text-blue-200 [.light_&]:text-blue-800",
  "border-violet-400/50 bg-violet-600/15 text-violet-200 [.light_&]:text-violet-800",
] as const;

export function StarGardenGame({ onBack, onComplete }: PracticeProps) {
  const s = copy[useLang()];
  // Identical SSR and first-client markup.
  const [board, setBoard] = useState(() => newGarden(() => 0));
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [moves, setMoves] = useState(GARDEN_TURNS);
  const [invalid, setInvalid] = useState(false);
  function restart() {
    setBoard(newGarden());
    setPicked(null);
    setScore(0);
    setMoves(GARDEN_TURNS);
    setInvalid(false);
  }
  function select(index: number) {
    if (!moves) return;
    setInvalid(false);
    if (picked == null || picked === index) {
      setPicked(picked === index ? null : index);
      return;
    }
    const distance =
      Math.abs((picked % GARDEN_WIDTH) - (index % GARDEN_WIDTH)) +
      Math.abs(Math.floor(picked / GARDEN_WIDTH) - Math.floor(index / GARDEN_WIDTH));
    if (distance !== 1) {
      setPicked(index);
      return;
    }
    setPicked(null);
    const next = playGarden(board, picked, index);
    if (!next) {
      setInvalid(true);
      return;
    }
    const nextScore = score + next.score;
    setBoard(next.board);
    setScore(nextScore);
    setMoves(moves - 1);
    if (moves === 1) onComplete(nextScore);
  }
  return (
    <Frame title={s.garden} instructions={s.gardenHelp} onBack={onBack} onRestart={restart}>
      <div className="mb-3 flex justify-between gap-2 rounded-2xl border border-line bg-subtle px-3 py-2 text-sm tabular-nums">
        <span>
          {s.score}: <strong>{score}</strong>
        </span>
        <span>
          {s.move}: <strong>{moves}</strong>
        </span>
      </div>
      <div
        data-game-board="garden"
        className="grid grid-cols-6 gap-1 rounded-2xl border border-line bg-elev p-1.5 sm:gap-2 sm:p-2"
      >
        {board.map((piece, i) => {
          const Plant = PLANTS[piece];
          return (
            <button
              key={i}
              type="button"
              aria-pressed={picked === i}
              disabled={!moves}
              aria-label={`${Math.floor(i / GARDEN_WIDTH) + 1}:${(i % GARDEN_WIDTH) + 1} · ${s.flowers[piece]}`}
              data-garden-piece={piece}
              onClick={() => select(i)}
              className={`press grid aspect-square min-h-9 min-w-0 place-items-center rounded-xl border ${GARDEN_COLORS[piece]} ${picked === i ? "ring-2 ring-inset ring-accent" : ""}`}
            >
              <Plant aria-hidden="true" className="size-[57%] max-h-7 max-w-7" />
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-3 min-h-5 text-center text-sm">
        {!moves ? `${s.finish} · ${s.best}: ${score}` : invalid ? s.noMatch : ""}
      </p>
    </Frame>
  );
}

type localizedText = Record<Lang, string>;
const Q = (ru: string, en: string, kk: string): localizedText => ({ ru, en, kk });
const QUESTIONS = [
  {
    question: Q(
      "Какая планета ближе всего к Солнцу?",
      "Which planet is closest to the Sun?",
      "Күнге ең жақын ғаламшар қайсы?",
    ),
    choices: [
      Q("Меркурий", "Mercury", "Меркурий"),
      Q("Венера", "Venus", "Шолпан"),
      Q("Марс", "Mars", "Марс"),
    ],
  },
  {
    question: Q(
      "На каком небесном теле есть Море Спокойствия?",
      "Where is the Sea of Tranquility?",
      "Тыныштық теңізі қай аспан денесінде?",
    ),
    choices: [
      Q("На Луне", "The Moon", "Айда"),
      Q("На Марсе", "Mars", "Марста"),
      Q("На Венере", "Venus", "Шолпанда"),
    ],
  },
  {
    question: Q(
      "Что измеряют в световых годах?",
      "What does a light-year measure?",
      "Жарық жылы нені өлшейді?",
    ),
    choices: [
      Q("Расстояние", "Distance", "Қашықтық"),
      Q("Время", "Time", "Уақыт"),
      Q("Яркость", "Brightness", "Жарықтық"),
    ],
  },
  {
    question: Q(
      "Какая планета самая большая в Солнечной системе?",
      "Which is the largest planet in the Solar System?",
      "Күн жүйесіндегі ең үлкен ғаламшар қайсы?",
    ),
    choices: [
      Q("Юпитер", "Jupiter", "Юпитер"),
      Q("Сатурн", "Saturn", "Сатурн"),
      Q("Нептун", "Neptune", "Нептун"),
    ],
  },
  {
    question: Q(
      "Как называется наша галактика?",
      "What is our galaxy called?",
      "Біздің галактиканың атауы қандай?",
    ),
    choices: [
      Q("Млечный Путь", "Milky Way", "Құс жолы"),
      Q("Андромеда", "Andromeda", "Андромеда"),
      Q("Магелланово Облако", "Magellanic Cloud", "Магеллан бұлты"),
    ],
  },
  {
    question: Q(
      "Какой газ преобладает в атмосфере Земли?",
      "Which gas makes up most of Earth's atmosphere?",
      "Жер атмосферасында қай газ басым?",
    ),
    choices: [
      Q("Азот", "Nitrogen", "Азот"),
      Q("Кислород", "Oxygen", "Оттек"),
      Q("Аргон", "Argon", "Аргон"),
    ],
  },
  {
    question: Q(
      "Кто первым полетел в космос?",
      "Who was the first human in space?",
      "Ғарышқа алғаш ұшқан адам кім?",
    ),
    choices: [
      Q("Юрий Гагарин", "Yuri Gagarin", "Юрий Гагарин"),
      Q("Нил Армстронг", "Neil Armstrong", "Нил Армстронг"),
      Q("Алан Шепард", "Alan Shepard", "Алан Шепард"),
    ],
  },
  {
    question: Q("Что такое Солнце?", "What is the Sun?", "Күн дегеніміз не?"),
    choices: [
      Q("Звезда", "A star", "Жұлдыз"),
      Q("Планета", "A planet", "Ғаламшар"),
      Q("Спутник", "A moon", "Серік"),
    ],
  },
  {
    question: Q(
      "Сколько естественных спутников у Земли?",
      "How many natural satellites does Earth have?",
      "Жердің неше табиғи серігі бар?",
    ),
    choices: [Q("Один", "One", "Бір"), Q("Два", "Two", "Екі"), Q("Три", "Three", "Үш")],
  },
  {
    question: Q(
      "Что вызывает смену дня и ночи на Земле?",
      "What causes day and night on Earth?",
      "Жерде күн мен түн неге алмасады?",
    ),
    choices: [
      Q("Вращение Земли вокруг оси", "Earth spinning on its axis", "Жердің өз осінен айналуы"),
      Q("Вращение Луны", "The Moon's rotation", "Айдың айналуы"),
      Q("Обращение Земли вокруг Солнца", "Earth orbiting the Sun", "Жердің Күнді айналуы"),
    ],
  },
  {
    question: Q(
      "Какую планету называют красной?",
      "Which planet is called the Red Planet?",
      "Қай ғаламшарды қызыл ғаламшар деп атайды?",
    ),
    choices: [
      Q("Марс", "Mars", "Марс"),
      Q("Венера", "Venus", "Шолпан"),
      Q("Юпитер", "Jupiter", "Юпитер"),
    ],
  },
  {
    question: Q(
      "Как называется первый искусственный спутник Земли?",
      "What was Earth's first artificial satellite called?",
      "Жердің алғашқы жасанды серігі қалай аталды?",
    ),
    choices: [
      Q("Спутник-1", "Sputnik 1", "Спутник-1"),
      Q("Восток-1", "Vostok 1", "Восток-1"),
      Q("Аполлон-11", "Apollo 11", "Аполлон-11"),
    ],
  },
] as const;
const QUESTION_COUNT = 8;
function shuffled<T>(input: readonly T[]) {
  const items = [...input];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function makeQuiz(random: boolean) {
  const ids = QUESTIONS.map((_, index) => index);
  return (random ? shuffled(ids) : ids).slice(0, QUESTION_COUNT).map((id, i) => ({
    ...QUESTIONS[id],
    order: random ? shuffled([0, 1, 2]) : [0, 1, 2].map((n) => (n + i + 1) % 3),
  }));
}
export function SpaceQuizGame({ onBack, onComplete }: PracticeProps) {
  const lang = useLang();
  const s = copy[lang];
  const [questions, setQuestions] = useState(() => makeQuiz(false));
  const [position, setPosition] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const awarded = useRef(false);
  const current = questions[position];
  const answered = chosen !== null;
  function restart() {
    awarded.current = false;
    setQuestions(makeQuiz(true));
    setPosition(0);
    setChosen(null);
    setScore(0);
  }
  function advance() {
    if (!answered || !current) return;
    const next = position + 1;
    if (next === questions.length && !awarded.current) {
      awarded.current = true;
      onComplete(score);
    }
    setPosition(next);
    setChosen(null);
  }
  return (
    <Frame title={s.quiz} instructions={s.quizHelp} onBack={onBack} onRestart={restart}>
      <section
        data-game-board="trivia"
        className="rounded-3xl border border-line bg-elev p-4 sm:p-5"
      >
        {current ? (
          <>
            <div className="mb-2 flex justify-between gap-2 text-xs font-medium text-muted">
              <span>
                {s.question} {position + 1} / {questions.length}
              </span>
              <span>
                {s.score}: {score}
              </span>
            </div>
            <h3 className="mb-4 font-serif text-xl leading-snug">{current.question[lang]}</h3>
            <div className="grid gap-2">
              {current.order.map((index) => (
                <button
                  key={index}
                  type="button"
                  disabled={answered}
                  aria-pressed={chosen === index}
                  onClick={() => {
                    setChosen(index);
                    if (index === 0) setScore(score + 1);
                  }}
                  className={`press min-h-11 rounded-xl border px-3 py-2 text-start text-sm ${answered && index === 0 ? "border-emerald-500 bg-emerald-500/10" : chosen === index ? "border-red-500 bg-red-500/10" : "border-line bg-subtle"}`}
                >
                  {current.choices[index][lang]}
                </button>
              ))}
            </div>
            <p role="status" className="mt-3 min-h-5 text-sm">
              {answered
                ? chosen === 0
                  ? s.correct
                  : `${s.wrong}: ${current.choices[0][lang]}`
                : ""}
            </p>
            {answered && (
              <button
                type="button"
                onClick={advance}
                className="press mt-2 min-h-11 w-full rounded-xl bg-accent px-3 text-sm font-semibold text-accent-fg"
              >
                {position === questions.length - 1 ? s.result : s.next}
              </button>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 py-5 text-center" role="status">
            <Trophy aria-hidden="true" className="size-8 text-accent" />
            <h3 className="font-serif text-xl">{s.finish}</h3>
            <strong className="text-lg tabular-nums">
              {score} / {questions.length}
            </strong>
          </div>
        )}
      </section>
    </Frame>
  );
}
