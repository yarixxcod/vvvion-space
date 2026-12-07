import { stickerUrl } from "@/lib/stickers";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  Flower2,
  Grid3X3,
  Layers3,
  Orbit,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { useCircleNest } from "@/lib/circle-history";
import { claimMergePayout, getMergePurse, type MergePurse } from "@/lib/social/merge";
import { TilesGame, MemoryGame, LightsGame } from "@/components/yaronetic/puzzle-games";
import { GAME_RULES } from "@/lib/games/payout";
import { MineGame } from "@/components/yaronetic/mine-game";
import { SnakeGame } from "@/components/yaronetic/snake-game";
import { StarGardenGame, SpaceQuizGame } from "@/components/yaronetic/arcade-practice";
import { BlockDropGame } from "@/components/yaronetic/block-drop-game";
import { SlidePuzzleGame } from "@/components/yaronetic/slide-puzzle-game";
import { useLang } from "@/lib/lang";
import {
  awardPractice,
  dailyVariety,
  dayKey,
  loadPractice,
  restorePractice,
  savePractice,
  type PracticeId,
  type PracticeProgress,
  PRACTICE_IDS,
} from "@/lib/games/arcade";

type Chain = "bake" | "garden" | "craft";
type Item = { k: Chain; lv: number };
type Cell = null | { gen: true } | Item;
type Order = { id: string; ticket: string; k: Chain; lv: number; n: number; pay: number };
type Save = { cells: Cell[]; energy: number; energyAt: number; orders: Order[]; next: number };

const KEY = "vvvion.merge.v1";
const SIZE = 30;
const MAX_E = 24;
const REGEN = 3 * 60 * 1000;
const MAX_LV = 5;

const CHAINS: Record<
  Chain,
  { name: string; items: { name: string; code: string; emoji: string }[] }
> = {
  bake: {
    name: "Пекарня",
    items: [
      { name: "Колос", code: "1f33e", emoji: "🌾" },
      { name: "Хлеб", code: "1f35e", emoji: "🍞" },
      { name: "Круассан", code: "1f950", emoji: "🥐" },
      { name: "Пончик", code: "1f369", emoji: "🍩" },
      { name: "Торт", code: "1f370", emoji: "🍰" },
    ],
  },
  garden: {
    name: "Сад",
    items: [
      { name: "Росток", code: "1f331", emoji: "🌱" },
      { name: "Цветок", code: "1f33c", emoji: "🌼" },
      { name: "Тюльпан", code: "1f337", emoji: "🌷" },
      { name: "Букет", code: "1f490", emoji: "💐" },
      { name: "Роза", code: "1f339", emoji: "🌹" },
    ],
  },
  craft: {
    name: "Мастерская",
    items: [
      { name: "Камень", code: "1faa8", emoji: "🪨" },
      { name: "Кирпич", code: "1f9f1", emoji: "🧱" },
      { name: "Амфора", code: "1f3fa", emoji: "🏺" },
      { name: "Молот", code: "1f528", emoji: "🔨" },
      { name: "Кубок", code: "1f3c6", emoji: "🏆" },
    ],
  },
};

const PATTERNS = [
  { lv: 2, n: 1, pay: 4 },
  { lv: 2, n: 2, pay: 6 },
  { lv: 3, n: 1, pay: 8 },
  { lv: 3, n: 2, pay: 10 },
  { lv: 4, n: 1, pay: 12 },
];

const FACES = ["1F9D1", "1F468", "1F469", "1F474", "1F475", "1F9D3"];

function apple(code: string) {
  return `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${code}.png`;
}

function icon(code: string) {
  return `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${code}.png`;
}

function ticket() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => (byte % 36).toString(36)).join("");
}

function makeOrder(n: number): Order {
  const pattern = PATTERNS[n % PATTERNS.length] ?? PATTERNS[0];
  const chains: Chain[] = ["bake", "garden", "craft"];
  return {
    id: `o${n}`,
    ticket: ticket(),
    k: chains[n % chains.length] ?? "bake",
    lv: pattern.lv,
    n: pattern.n,
    pay: pattern.pay,
  };
}

function fresh(): Save {
  const cells: Cell[] = Array.from({ length: SIZE }, () => null);
  cells[0] = { gen: true };
  const starters: Item[] = [
    { k: "bake", lv: 1 },
    { k: "bake", lv: 1 },
    { k: "garden", lv: 1 },
    { k: "garden", lv: 1 },
    { k: "craft", lv: 1 },
    { k: "craft", lv: 1 },
    { k: "bake", lv: 2 },
  ];
  starters.forEach((item, index) => {
    cells[index + 1] = item;
  });
  return {
    cells,
    energy: MAX_E,
    energyAt: Date.now(),
    orders: [makeOrder(1), makeOrder(2), makeOrder(3)],
    next: 4,
  };
}

function isItem(cell: Cell): cell is Item {
  return Boolean(cell && !("gen" in cell));
}

function revive(raw: unknown): Save {
  if (!raw || typeof raw !== "object") return fresh();
  const data = raw as Partial<Save>;
  if (!Array.isArray(data.cells) || data.cells.length !== SIZE) return fresh();
  const cells = data.cells.map((cell): Cell => {
    if (!cell || typeof cell !== "object") return null;
    if ("gen" in cell) return null;
    return ["bake", "garden", "craft"].includes(cell.k) &&
      Number.isInteger(cell.lv) &&
      cell.lv >= 1 &&
      cell.lv <= MAX_LV
      ? { k: cell.k, lv: cell.lv }
      : null;
  });
  cells[0] = { gen: true };
  const validOrders =
    Array.isArray(data.orders) &&
    data.orders.length === 3 &&
    data.orders.every(
      (order) =>
        order &&
        typeof order.id === "string" &&
        typeof order.ticket === "string" &&
        /^[a-z0-9]{8,16}$/.test(order.ticket) &&
        ["bake", "garden", "craft"].includes(order.k) &&
        PATTERNS.some((p) => p.lv === order.lv && p.n === order.n && p.pay === order.pay),
    );
  return {
    cells,
    energy:
      typeof data.energy === "number" && Number.isFinite(data.energy)
        ? Math.max(0, Math.min(MAX_E, Math.floor(data.energy)))
        : MAX_E,
    energyAt:
      typeof data.energyAt === "number" && Number.isFinite(data.energyAt)
        ? Math.min(Date.now(), Math.max(0, data.energyAt))
        : Date.now(),
    orders: validOrders ? data.orders! : [makeOrder(1), makeOrder(2), makeOrder(3)],
    next:
      typeof data.next === "number" && Number.isSafeInteger(data.next) && data.next >= 4
        ? data.next
        : 4,
  };
}

function withEnergy(save: Save, now = Date.now()): Save {
  if (save.energy >= MAX_E) return { ...save, energy: MAX_E, energyAt: now };
  const gain = Math.floor((now - save.energyAt) / REGEN);
  if (gain <= 0) return save;
  const energy = Math.min(MAX_E, save.energy + gain);
  return { ...save, energy, energyAt: energy >= MAX_E ? now : save.energyAt + gain * REGEN };
}

function readSave(): Save {
  try {
    return withEnergy(revive(JSON.parse(localStorage.getItem(KEY) || "")));
  } catch {
    return fresh();
  }
}

function glyph(item: Item) {
  return CHAINS[item.k].items[item.lv - 1] ?? CHAINS[item.k].items[0];
}

function have(cells: Cell[], order: Order) {
  return cells.filter((cell) => isItem(cell) && cell.k === order.k && cell.lv === order.lv).length;
}

function customer(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash + char.charCodeAt(0)) % FACES.length;
  return FACES[hash] ?? FACES[0];
}

const WASH: Record<Chain, string> = {
  bake: "color-mix(in oklab, #e2a15a 22%, var(--bg))",
  garden: "color-mix(in oklab, #6aaa6a 22%, var(--bg))",
  craft: "color-mix(in oklab, #8aa0b8 24%, var(--bg))",
};

function pickChain(orders: Order[]): Chain {
  const chains: Chain[] = ["bake", "garden", "craft"];
  if (orders.length && Math.random() < 0.7) {
    const order = orders[Math.floor(Math.random() * orders.length)];
    if (order) return order.k;
  }
  return chains[Math.floor(Math.random() * chains.length)] ?? "bake";
}

const catalogCopy = {
  ru: {
    heading: "Небольшой перерыв",
    intro: "Браузерные игры. Без ставок и покупок ходов.",
    all: "Все игры",
    legacy: "С наградами",
    puzzle: "Тренировка",
    today: "Сегодня · UTC",
    track: "Личный прогресс",
    xpInfo:
      "Очки Arcade хранятся на этом устройстве. Их нельзя купить, перевести или обменять на вубли.",
    first: "Две разные игры",
    third: "Три раунда",
    rounds: "Раундов",
    unlocked: "Значки",
    milestone: "Дебют · 1 раунд",
    collector: "Коллекционер · попробуйте все новые игры",
    veteran: "Завсегдатай · 12 раундов",
    sound: "Звуки Arcade",
    record: "Личный рекорд",
    practice: "Без выплат",
    payments: "Как работают награды в вублях",
    explanation:
      "Прилавок — до 60, змейка — до 36, сапёр — до 40 вублей за последние 24 часа. После лимита можно играть дальше. Очки Arcade не меняют этот баланс.",
    names: [
      "Прилавок",
      "Змейка",
      "Сапёр",
      "2048 · Орбита",
      "Созвездия",
      "Погаси звёзды",
      "Звёздный сад",
      "Орбитальные блоки",
      "Космоквиз",
      "Пятнашки",
    ],
    descriptions: [
      "Соединяйте предметы и собирайте заказы",
      "Собирайте яблоки, избегайте хвоста",
      "Откройте поле без единой мины",
      "Соединяйте числа и покорите 2048",
      "Находите пары и тренируйте память",
      "Одна клетка меняет всё вокруг",
      "Собирайте цветы и ловите цепочки",
      "Вращайте фигуры и заполняйте ряды",
      "Проверьте, что знаете о космосе",
      "Сдвигайте плитки и восстановите порядок",
    ],
    tags: [
      "Слияние",
      "Аркада",
      "Логика",
      "Числа",
      "Память",
      "Логика",
      "Три в ряд",
      "Аркада",
      "Викторина",
      "Логика",
    ],
    cap: (value: number) => `До ${value} вуб. / 24 ч`,
  },
  en: {
    heading: "Take a little break",
    intro: "Browser games. No stakes or paid moves.",
    all: "All games",
    legacy: "With rewards",
    puzzle: "Practice",
    today: "Today · UTC",
    track: "Personal progress",
    xpInfo:
      "Arcade points are saved on this device. You can't buy, transfer, or exchange them for Vubli.",
    first: "Two different games",
    third: "Three rounds",
    rounds: "Rounds",
    unlocked: "Badges",
    milestone: "Debut · 1 round",
    collector: "Collector · try every new game",
    veteran: "Regular · 12 rounds",
    sound: "Arcade sounds",
    record: "Personal best",
    practice: "No payouts",
    payments: "How Vubli rewards work",
    explanation:
      "Stall: up to 60, Snake: up to 36, Mines: up to 40 Vubli per rolling 24 hours. Play can continue after the cap. Arcade points do not change this balance.",
    names: [
      "Stall",
      "Snake",
      "Mines",
      "2048 · Orbit",
      "Constellations",
      "Lights Out",
      "Star Garden",
      "Orbital Blocks",
      "Space Quiz",
      "Fifteen Puzzle",
    ],
    descriptions: [
      "Merge items and complete orders",
      "Collect apples and avoid the tail",
      "Clear the board without hitting a mine",
      "Merge numbers to reach 2048",
      "Match pairs and train your memory",
      "One cell changes everything around it",
      "Match flowers and chain combos",
      "Rotate shapes and clear rows",
      "Test what you know about space",
      "Slide tiles and restore the order",
    ],
    tags: [
      "Merge",
      "Arcade",
      "Logic",
      "Numbers",
      "Memory",
      "Logic",
      "Match 3",
      "Arcade",
      "Trivia",
      "Logic",
    ],
    cap: (value: number) => `Up to ${value} Vubli / 24 h`,
  },
  kk: {
    heading: "Шағын үзіліс",
    intro: "Браузерлік ойындар. Бәс тігу және ақылы жүріс жоқ.",
    all: "Барлық ойын",
    legacy: "Сыйақылы",
    puzzle: "Жаттығу",
    today: "Бүгін · UTC",
    track: "Жеке ілгерілеу",
    xpInfo:
      "Arcade ұпайлары осы құрылғыда сақталады. Оларды сатып алуға, аударуға не вублиге айырбастауға болмайды.",
    first: "Екі түрлі ойын",
    third: "Үш кезең",
    rounds: "Кезең саны",
    unlocked: "Белгілер",
    milestone: "Бастама · 1 кезең",
    collector: "Жинаушы · барлық жаңа ойынды ойнаңыз",
    veteran: "Тұрақты ойыншы · 12 кезең",
    sound: "Arcade дыбыстары",
    record: "Жеке рекорд",
    practice: "Төлем жоқ",
    payments: "Вубли сыйақылары қалай есептеледі",
    explanation:
      "Сөре: 60, Жылан: 36, Сапер: 40 вублиге дейін, соңғы 24 сағат ішінде. Шекке жеткенде ойынды жалғастыруға болады. Arcade ұпайлары бұл теңгерімді өзгертпейді.",
    names: [
      "Сөре",
      "Жылан",
      "Сапер",
      "2048 · Орбита",
      "Шоқжұлдыздар",
      "Жұлдыздарды сөндір",
      "Жұлдызды бақ",
      "Орбиталық блоктар",
      "Ғарыш викторинасы",
      "Он бес",
    ],
    descriptions: [
      "Заттарды біріктіріп, тапсырыстарды жинаңыз",
      "Алма жинап, құйрықтан аулақ болыңыз",
      "Минаға баспай алаңды ашыңыз",
      "Сандарды біріктіріп, 2048-ге жетіңіз",
      "Жұптарды тауып, жадыңызды жаттықтырыңыз",
      "Бір ұяшық айналасын өзгертеді",
      "Гүлдерді қатарға жинаңыз",
      "Пішіндерді бұрып, қатарларды толтырыңыз",
      "Ғарыш туралы біліміңізді тексеріңіз",
      "Тақташаларды жылжытып, ретімен қойыңыз",
    ],
    tags: [
      "Біріктіру",
      "Аркада",
      "Логика",
      "Сандар",
      "Жад",
      "Логика",
      "Үшеуі бір қатарда",
      "Аркада",
      "Викторина",
      "Логика",
    ],
    cap: (value: number) => `24 сағатына ${value} вублиге дейін`,
  },
};
const LEGACY_GAMES = ["stall", "snake", "mine"] as const;
const CATALOG_IDS = [
  ...LEGACY_GAMES,
  "tiles",
  "memory",
  "lights",
  "garden",
  "blocks",
  "trivia",
  "slide",
] as const;
type CatalogId = (typeof CATALOG_IDS)[number];
const PRACTICE_COVERS = {
  garden: {
    icon: Flower2,
    wash: "radial-gradient(circle at 58% 28%, #487f6a, #173645 67%, #122a35)",
    ink: "#b9f1c2",
  },
  blocks: {
    icon: Layers3,
    wash: "radial-gradient(circle at 60% 30%, #7454ab, #352656 64%, #231c44)",
    ink: "#e0cbff",
  },
  trivia: {
    icon: Orbit,
    wash: "radial-gradient(circle at 61% 30%, #426fa0, #192e59 67%, #182349)",
    ink: "#c5e8ff",
  },
  slide: {
    icon: Grid3X3,
    wash: "radial-gradient(circle at 60% 30%, #a27339, #694838 60%, #452d36)",
    ink: "#ffe2ab",
  },
} as const;
function isPractice(id: CatalogId): id is PracticeId {
  return Object.hasOwn(PRACTICE_COVERS, id);
}
function isLegacy(id: CatalogId): id is (typeof LEGACY_GAMES)[number] {
  return LEGACY_GAMES.some((legacy) => id === legacy);
}

export function Games() {
  const lang = useLang();
  const s = catalogCopy[lang];
  const format = new Intl.NumberFormat(lang);
  const [open, setOpen] = useState<CatalogId | null>(null);
  const [filter, setFilter] = useState<"all" | "paid" | "puzzle">("all");
  const [progress, setProgress] = useState(() => restorePractice(null, ""));
  const progressRef = useRef(progress);
  const soundRef = useRef<AudioContext | null>(null);
  const publish = useCallback((next: PracticeProgress) => {
    progressRef.current = next;
    setProgress(next);
    savePractice(next);
  }, []);
  function chime() {
    try {
      if (!progressRef.current.sound || typeof AudioContext === "undefined") return;
      const context = soundRef.current ?? new AudioContext();
      soundRef.current = context;
      if (context.state === "suspended") void context.resume().catch(() => undefined);
      for (const [i, frequency] of [523, 659, 784].entries()) {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        const start = context.currentTime + i * 0.073;
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        envelope.gain.setValueAtTime(0.0001, start);
        envelope.gain.linearRampToValueAtTime(0.07, start + 0.016);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.17);
        oscillator.connect(envelope).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.18);
        oscillator.onended = () => {
          oscillator.disconnect();
          envelope.disconnect();
        };
      }
    } catch {
      // Browsers can disable audio without affecting the game.
    }
  }
  function complete(id: PracticeId, score: number) {
    publish(awardPractice(progressRef.current, id, score));
    chime();
  }
  useCircleNest(open !== null, () => setOpen(null));
  useEffect(() => {
    const initial = loadPractice();
    progressRef.current = initial;
    setProgress(initial);
    function checkDay() {
      if (progressRef.current.day !== dayKey()) publish(restorePractice(progressRef.current));
    }
    const timer = setInterval(checkDay, 60_000);
    document.addEventListener("visibilitychange", checkDay);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkDay);
      if (soundRef.current) void soundRef.current.close().catch(() => undefined);
      soundRef.current = null;
    };
  }, [publish]);
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [open]);
  if (open === "tiles") return <TilesGame onBack={() => setOpen(null)} />;
  if (open === "memory") return <MemoryGame onBack={() => setOpen(null)} />;
  if (open === "lights") return <LightsGame onBack={() => setOpen(null)} />;
  if (open === "stall") return <Table onBack={() => setOpen(null)} />;
  if (open === "snake") return <SnakeGame onBack={() => setOpen(null)} />;
  if (open === "mine") return <MineGame onBack={() => setOpen(null)} />;
  if (open === "garden")
    return (
      <StarGardenGame
        onBack={() => setOpen(null)}
        onComplete={(score) => complete("garden", score)}
      />
    );
  if (open === "blocks")
    return (
      <BlockDropGame
        onBack={() => setOpen(null)}
        onComplete={(score) => complete("blocks", score)}
      />
    );
  if (open === "trivia")
    return (
      <SpaceQuizGame
        onBack={() => setOpen(null)}
        onComplete={(score) => complete("trivia", score)}
      />
    );
  if (open === "slide")
    return (
      <SlidePuzzleGame
        onBack={() => setOpen(null)}
        onComplete={(score) => complete("slide", score)}
      />
    );
  const roundCount = Object.values(progress.daily).reduce((sum, n) => sum + n, 0);
  const variety = dailyVariety(progress);
  const tried = Object.values(progress.played).filter(Boolean).length;
  return (
    <div className="h-full overflow-y-auto px-4 py-4" data-games-catalog>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[.18em] text-muted">
            VVVion Arcade
          </p>
          <h2 className="mt-1 font-serif text-3xl tracking-tight">{s.heading}</h2>
          <p className="mt-1 text-sm text-muted">{s.intro}</p>
        </div>
        <button
          type="button"
          aria-label={s.sound}
          title={s.sound}
          aria-pressed={progress.sound}
          onClick={() => {
            const sound = !progress.sound;
            publish({ ...progress, sound });
            if (sound) chime();
          }}
          className="press grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-elev"
        >
          {progress.sound ? (
            <Volume2 aria-hidden="true" className="size-5 text-accent" />
          ) : (
            <VolumeX aria-hidden="true" className="size-5 text-muted" />
          )}
        </button>
      </div>
      <section
        className="mt-4 rounded-3xl border border-line bg-elev px-4 py-3"
        aria-label={s.track}
        data-arcade-progress
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
            <Trophy className="size-4 text-accent" aria-hidden="true" />
            {s.track}
          </h3>
          <strong className="text-sm tabular-nums" data-arcade-xp={progress.points}>
            {format.format(progress.points)} XP
          </strong>
        </div>
        <p className="mt-1 text-xs text-muted">{s.xpInfo}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium">{s.today}</span>
          <span className="rounded-full border border-line bg-subtle px-2.5 py-1">
            {s.first} {Math.min(variety, 2)}/2 · 15 XP
          </span>
          <span className="rounded-full border border-line bg-subtle px-2.5 py-1">
            {s.third} {Math.min(roundCount, 3)}/3 · 10 XP
          </span>
        </div>
        <details className="mt-2 text-xs text-muted">
          <summary className="min-h-8 cursor-pointer py-2">
            {s.unlocked}{" "}
            {
              [progress.total >= 1, tried === PRACTICE_IDS.length, progress.total >= 12].filter(
                Boolean,
              ).length
            }
            /3 · {s.rounds}: {format.format(progress.total)}
          </summary>
          <ul className="grid gap-1 pb-2">
            {(
              [
                [s.milestone, progress.total >= 1],
                [s.collector, tried === PRACTICE_IDS.length],
                [s.veteran, progress.total >= 12],
              ] as const
            ).map(([label, earned]) => (
              <li key={label}>
                {earned ? "✓" : "○"} {label}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <div className="my-4 flex gap-2 overflow-x-auto pb-1" aria-label={s.all}>
        {(
          [
            ["all", s.all],
            ["paid", s.legacy],
            ["puzzle", s.puzzle],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={
              filter === id
                ? "press min-h-11 shrink-0 rounded-full bg-accent px-3 text-xs font-medium text-accent-fg"
                : "press min-h-11 shrink-0 rounded-full border border-line px-3 text-xs text-muted"
            }
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 min-[650px]:grid-cols-3 min-[1120px]:grid-cols-4">
        {CATALOG_IDS.map((id, i) => {
          const legacy = isLegacy(id);
          if ((filter === "paid" && !legacy) || (filter === "puzzle" && legacy)) return null;
          const practice = isPractice(id);
          const cover = practice ? PRACTICE_COVERS[id] : null;
          const Icon = cover?.icon;
          return (
            <button
              key={id}
              type="button"
              data-game-id={id}
              onClick={() => setOpen(id)}
              className="game-tile press group flex min-w-0 flex-col overflow-hidden rounded-3xl border border-line bg-elev text-start"
            >
              <span
                className="relative grid aspect-[5/4] w-full place-items-center overflow-hidden bg-[#21172f]"
                style={cover ? { background: cover.wash, color: cover.ink } : undefined}
              >
                {Icon ? (
                  <span className="grid size-[55%] place-items-center rounded-[36%] border border-white/35 bg-white/10 shadow-xl motion-safe:transition-transform motion-safe:group-hover:scale-105">
                    <Icon className="size-[55%]" aria-hidden="true" strokeWidth={1.35} />
                  </span>
                ) : (
                  <img
                    src={`/games/${id}-v2.webp`}
                    alt=""
                    width="512"
                    height="512"
                    loading={i < 2 ? "eager" : "lazy"}
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transform-none"
                  />
                )}
                <span className="absolute start-2 top-2 rounded-full bg-[#171021d9] px-2 py-1 text-[9px] font-medium text-[#f1e8ff]">
                  {s.tags[i]}
                </span>
              </span>
              <span className="flex flex-1 flex-col px-3 py-3">
                <span className="block text-sm font-semibold leading-snug">{s.names[i]}</span>
                <span className="mt-1 block min-h-8 text-[11px] leading-relaxed text-muted">
                  {s.descriptions[i]}
                </span>
                <span
                  className={`mt-3 block text-[10px] font-medium ${legacy ? "text-fg" : "text-muted"}`}
                >
                  {legacy
                    ? s.cap(GAME_RULES[id].cap)
                    : practice && progress.played[id]
                      ? `${s.record}: ${format.format(progress.best[id] ?? 0)}`
                      : s.practice}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 rounded-2xl border border-line bg-subtle p-4">
        <p className="text-xs font-medium">{s.payments}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">{s.explanation}</p>
      </div>
    </div>
  );
}

function Table({ onBack }: { onBack: () => void }) {
  const [save, setSave] = useState<Save>(fresh);
  const [ready, setReady] = useState(false);
  const [purse, setPurse] = useState<MergePurse | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [burst, setBurst] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<number | null>(null);
  const point = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);

  useEffect(() => {
    setSave(readSave());
    setReady(true);
    void getMergePurse()
      .then(setPurse)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
      /* gameplay continues when storage is full */
    }
  }, [ready, save]);

  useEffect(() => {
    const timer = window.setInterval(() => setSave((current) => withEnergy(current)), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  function commit(next: Save) {
    setSave(withEnergy(next));
  }

  function spawn() {
    const now = withEnergy(save);
    if (now.energy < 1) {
      const wait = Math.max(1, Math.ceil((REGEN - (Date.now() - now.energyAt)) / 60_000));
      toast(`Мешок пуст. Новая вещь через ${wait} мин.`);
      commit(now);
      return;
    }
    const hole = now.cells.findIndex((cell) => cell === null);
    if (hole < 0) {
      toast("На столе нет места");
      return;
    }
    const k = pickChain(now.orders);
    const cells = now.cells.slice();
    cells[hole] = { k, lv: 1 };
    const energy = now.energy - 1;
    commit({ ...now, cells, energy, energyAt: now.energy >= MAX_E ? Date.now() : now.energyAt });
  }

  function place(from: number, target: number) {
    if (from === target) return;
    const source = save.cells[from];
    const dest = save.cells[target];
    if (!isItem(source) || (dest && "gen" in dest)) return;
    const cells = save.cells.slice();
    if (dest === null) {
      cells[target] = source;
      cells[from] = null;
      commit({ ...save, cells });
      return;
    }
    if (!isItem(dest)) return;
    if (source.k === dest.k && source.lv === dest.lv && source.lv < MAX_LV) {
      cells[target] = { k: source.k, lv: source.lv + 1 };
      cells[from] = null;
      commit({ ...save, cells });
      setBurst(target);
      window.setTimeout(() => setBurst((current) => (current === target ? null : current)), 460);
      return;
    }
    cells[target] = source;
    cells[from] = dest;
    commit({ ...save, cells });
  }

  function cellAt(x: number, y: number): number | null {
    const node = document.elementFromPoint(x, y);
    const raw =
      node instanceof Element ? node.closest("[data-cell]")?.getAttribute("data-cell") : null;
    if (raw == null) return null;
    const next = Number(raw);
    return Number.isInteger(next) ? next : null;
  }

  function tap(index: number, cell: Cell) {
    if (cell && "gen" in cell) {
      spawn();
      return;
    }
    if (!isItem(cell)) {
      if (picked != null) place(picked, index);
      setPicked(null);
      return;
    }
    if (picked == null) {
      setPicked(index);
      return;
    }
    if (picked === index) {
      setPicked(null);
      return;
    }
    place(picked, index);
    setPicked(null);
  }

  function restore(taken: { index: number; cell: Item }[]) {
    setSave((current) => {
      const cells = current.cells.slice();
      for (const hit of taken) {
        if (cells[hit.index] == null) cells[hit.index] = hit.cell;
      }
      return { ...current, cells };
    });
  }

  async function deliver(order: Order) {
    if (busy) return;
    const hits = save.cells
      .map((cell, index) => ({ cell, index }))
      .filter(
        (row): row is { cell: Item; index: number } =>
          isItem(row.cell) && row.cell.k === order.k && row.cell.lv === order.lv,
      )
      .slice(0, order.n);
    if (hits.length < order.n) return;
    const taken = hits.map((hit) => ({ index: hit.index, cell: hit.cell }));
    const cells = save.cells.slice();
    for (const hit of taken) cells[hit.index] = null;
    commit({ ...save, cells });
    setPicked(null);
    setBusy(true);
    try {
      if (purse && purse.today + order.pay > purse.cap) {
        setSave((current) => ({
          ...current,
          orders: current.orders.map((item) =>
            item.id === order.id ? makeOrder(current.next) : item,
          ),
          next: current.next + 1,
        }));
        toast("Заказ готов. Лимит наград исчерпан — играем без начисления.");
        return;
      }
      const next = await claimMergePayout({ data: { amount: order.pay, ticket: order.ticket } });
      setPurse(next);
      if (!next.credited && next.receipt !== "duplicate") {
        restore(taken);
        toast("Этот заказ уже сдан");
        return;
      }
      setSave((current) => ({
        ...current,
        orders: current.orders.map((item) =>
          item.id === order.id ? makeOrder(current.next) : item,
        ),
        next: current.next + 1,
      }));
      toast(next.receipt === "duplicate" ? "Заказ уже учтён" : `+${order.pay} вублей`);
    } catch (err) {
      restore(taken);
      toast.error(err instanceof Error ? err.message : "Выплата не прошла");
      void getMergePurse()
        .then(setPurse)
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  const waitMin =
    save.energy >= MAX_E
      ? 0
      : Math.max(1, Math.ceil((REGEN - (Date.now() - save.energyAt)) / 60_000));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <button
          type="button"
          className="press inline-flex size-10 items-center justify-center rounded-2xl text-muted"
          aria-label="К списку игр"
          onClick={onBack}
        >
          <ChevronLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-2xl tracking-tight">Прилавок</h2>
          <p className="text-xs text-faint">
            Энергия {save.energy}/{MAX_E}
            {waitMin ? ` · ещё через ${waitMin} мин` : ""}
            {purse ? ` · сегодня ${purse.today} из ${purse.cap}` : ""}
            {purse ? ` · на карте ${purse.balance}` : ""}
          </p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full bg-accent"
              style={{ width: `${(save.energy / MAX_E) * 100}%` }}
            />
          </div>
        </div>
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto px-3 pb-1">
        {save.orders.map((order) => {
          const item = glyph({ k: order.k, lv: order.lv });
          const readyCount = have(save.cells, order);
          const ok = readyCount >= order.n && !busy;
          return (
            <div
              key={order.id}
              className="w-48 shrink-0 rounded-2xl border border-line bg-elev p-2"
            >
              <div className="flex items-center gap-2">
                <Piece src={stickerUrl(customer(order.id))} emoji="🙂" label="Покупатель" />
                <Piece src={apple(item.code)} emoji={item.emoji} label={item.name} />
                <div className="min-w-0">
                  <p className="truncate text-sm">{item.name}</p>
                  <p className="text-xs text-faint">
                    {readyCount}/{order.n} · {order.pay} вублей
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!ok}
                className="press mt-2 h-9 w-full rounded-xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
                onClick={() => void deliver(order)}
              >
                Сдать
              </button>
            </div>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1.5" style={{ touchAction: "none" }}>
          {save.cells.map((cell, index) => {
            const item = isItem(cell) ? glyph(cell) : null;
            return (
              <button
                key={index}
                type="button"
                data-cell={index}
                aria-label={
                  cell && "gen" in cell
                    ? "Мешок, взять вещь"
                    : item
                      ? `${item.name}, уровень ${isItem(cell) ? cell.lv : 1}`
                      : "Пустая клетка"
                }
                className={`relative grid aspect-square place-items-center rounded-2xl border bg-bg ${over === index || picked === index ? "border-accent" : "border-line"} ${burst === index ? "merge-pop" : ""}`}
                style={{ background: isItem(cell) ? WASH[cell.k] : undefined }}
                onClick={() => {
                  if (skipClick.current) {
                    skipClick.current = false;
                    return;
                  }
                  tap(index, cell);
                }}
                onPointerDown={(event) => {
                  if (!isItem(cell)) return;
                  point.current = { x: event.clientX, y: event.clientY, moved: false };
                  drag.current = index;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const start = point.current;
                  if (!start || drag.current == null) return;
                  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8)
                    start.moved = true;
                  if (!start.moved) return;
                  setOver(cellAt(event.clientX, event.clientY));
                }}
                onPointerUp={(event) => {
                  const start = point.current;
                  const from = drag.current;
                  point.current = null;
                  drag.current = null;
                  setOver(null);
                  if (!start) return;
                  skipClick.current = true;
                  if (start.moved && from != null) {
                    const next = cellAt(event.clientX, event.clientY);
                    place(from, next == null ? from : next);
                    setPicked(null);
                    return;
                  }
                  tap(index, cell);
                }}
                onPointerCancel={() => {
                  point.current = null;
                  drag.current = null;
                  setOver(null);
                }}
              >
                {cell && "gen" in cell ? (
                  <Piece src={icon("1f392")} emoji="🎒" label="Мешок" />
                ) : null}
                {item && isItem(cell) ? (
                  <>
                    <Piece src={apple(item.code)} emoji={item.emoji} label={item.name} />
                    <span className="absolute right-1 bottom-0.5 text-xs tabular-nums text-faint">
                      {cell.lv}
                    </span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-faint">
          Нажмите мешок, чтобы достать вещь. Нажмите две одинаковые по очереди или перетащите одну
          на другую — получится следующая. Сдайте заказ покупателю. В сутки прилавок платит не
          больше 60 вублей.
        </p>
        <button
          type="button"
          className="press mx-auto mt-3 block h-10 rounded-xl px-3 text-xs text-muted"
          onClick={() => {
            if (!window.confirm("Собрать стол заново? Вубли, которые уже пришли, останутся."))
              return;
            const next = fresh();
            setSave(next);
            localStorage.setItem(KEY, JSON.stringify(next));
          }}
        >
          Собрать стол заново
        </button>
      </div>
    </div>
  );
}

function Piece({ src, emoji, label }: { src: string; emoji: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="text-2xl leading-none" aria-hidden="true">
        {emoji}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={label}
      className="size-9"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
