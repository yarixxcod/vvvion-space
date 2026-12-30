import { stickerUrl } from "@/lib/stickers";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import "./arena.css";
import { toast } from "sonner";
import { useTx } from "@/lib/lang";
import { claimMergePayout, getMergePurse, type MergePurse } from "@/lib/social/merge";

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

type Words = { ru: string; en: string; kk: string };
const say = (ru: string, en: string, kk: string): Words => ({ ru, en, kk });
const CHAINS: Record<Chain, { name: Words; items: { name: Words; code: string; emoji: string }[] }> = {
  bake: {
    name: say("Пекарня", "Bakery", "Наубайхана"),
    items: [
      { name: say("Колос", "Wheat", "Масақ"), code: "1f33e", emoji: "🌾" },
      { name: say("Хлеб", "Bread", "Нан"), code: "1f35e", emoji: "🍞" },
      { name: say("Круассан", "Croissant", "Круассан"), code: "1f950", emoji: "🥐" },
      { name: say("Пончик", "Doughnut", "Тәтті тоқаш"), code: "1f369", emoji: "🍩" },
      { name: say("Торт", "Cake", "Торт"), code: "1f370", emoji: "🍰" },
    ],
  },
  garden: {
    name: say("Сад", "Garden", "Бақ"),
    items: [
      { name: say("Росток", "Sprout", "Өскін"), code: "1f331", emoji: "🌱" },
      { name: say("Цветок", "Flower", "Гүл"), code: "1f33c", emoji: "🌼" },
      { name: say("Тюльпан", "Tulip", "Қызғалдақ"), code: "1f337", emoji: "🌷" },
      { name: say("Букет", "Bouquet", "Гүл шоғы"), code: "1f490", emoji: "💐" },
      { name: say("Роза", "Rose", "Раушан"), code: "1f339", emoji: "🌹" },
    ],
  },
  craft: {
    name: say("Мастерская", "Workshop", "Шеберхана"),
    items: [
      { name: say("Камень", "Stone", "Тас"), code: "1faa8", emoji: "🪨" },
      { name: say("Кирпич", "Brick", "Кірпіш"), code: "1f9f1", emoji: "🧱" },
      { name: say("Амфора", "Amphora", "Амфора"), code: "1f3fa", emoji: "🏺" },
      { name: say("Молот", "Hammer", "Балға"), code: "1f528", emoji: "🔨" },
      { name: say("Кубок", "Cup", "Кубок"), code: "1f3c6", emoji: "🏆" },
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

const FACES = ["fox-wave", "neko-coffee", "blob-laugh", "cosmo-hello", "fox-peace", "blob-cool", "neko-celebrate", "fox-tea"];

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

export function StallGame({ onBack }: { onBack: () => void }) {
  const tx = useTx();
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
      toast(tx({ ru: `Мешок пуст. Новая вещь через ${wait} мин.`, en: `The bag is empty. A new thing in ${wait} min.`, kk: `Қап бос. Жаңа зат ${wait} минуттан кейін.` }));
      commit(now);
      return;
    }
    const hole = now.cells.findIndex((cell) => cell === null);
    if (hole < 0) {
      toast(tx({ ru: "На столе нет места", en: "No room on the table", kk: "Үстелде орын жоқ" }));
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
        toast(tx({ ru: "Заказ готов. Награды на сегодня закончились, но играть можно дальше.", en: "The order is done. Today's prizes are over, but you can keep playing.", kk: "Тапсырыс дайын. Бүгінгі сыйақы бітті, бірақ ойнай беруге болады." }));
        return;
      }
      const next = await claimMergePayout({ data: { amount: order.pay, ticket: order.ticket } });
      setPurse(next);
      if (!next.credited && next.receipt !== "duplicate") {
        restore(taken);
        toast(tx({ ru: "Этот заказ уже сдан", en: "This order is already done", kk: "Бұл тапсырыс берілген" }));
        return;
      }
      setSave((current) => ({
        ...current,
        orders: current.orders.map((item) =>
          item.id === order.id ? makeOrder(current.next) : item,
        ),
        next: current.next + 1,
      }));
      toast(next.receipt === "duplicate" ? tx({ ru: "Заказ уже учтён", en: "Already counted", kk: "Тапсырыс есептелген" }) : tx({ ru: `+${order.pay} вублей`, en: `+${order.pay} Vubli`, kk: `+${order.pay} вубль` }));
    } catch (err) {
      restore(taken);
      toast.error(err instanceof Error ? err.message : tx({ ru: "Выплата не прошла", en: "The payout did not go through", kk: "Төлем өтпеді" }));
      void getMergePurse()
        .then(setPurse)
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  const chosen = picked == null ? null : save.cells[picked];
  const held = chosen && isItem(chosen) ? chosen : null;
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
          aria-label={tx({ ru: "К списку игр", en: "Back to games", kk: "Ойындар тізіміне" })}
          onClick={onBack}
        >
          <ChevronLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-2xl tracking-tight">{tx({ ru: "Прилавок", en: "Stall", kk: "Сөре" })}</h2>
          <p className="text-xs text-faint">
            {tx({ ru: "Энергия", en: "Energy", kk: "Қуат" })} {save.energy}/{MAX_E}
            {waitMin ? ` · ${tx({ ru: `ещё через ${waitMin} мин`, en: `more in ${waitMin} min`, kk: `${waitMin} минуттан кейін` })}` : ""}
            {purse ? ` · ${tx({ ru: `сегодня ${purse.today} из ${purse.cap}`, en: `today ${purse.today} of ${purse.cap}`, kk: `бүгін ${purse.today} / ${purse.cap}` })}` : ""}
          </p>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full bg-accent"
              style={{ width: `${(save.energy / MAX_E) * 100}%` }}
            />
          </div>
        </div>
      </div>
      <div className="stall min-h-0 flex-1">
      <div className="stall-orders">
        {save.orders.map((order) => {
          const item = glyph({ k: order.k, lv: order.lv });
          const readyCount = have(save.cells, order);
          const ok = readyCount >= order.n && !busy;
          return (
            <div
              key={order.id}
              className="w-48 shrink-0 rounded-2xl border border-line bg-elev p-2 lg:w-full"
            >
              <div className="flex items-center gap-2">
                <Piece src={stickerUrl(customer(order.id))} emoji="🙂" label={tx({ ru: "Покупатель", en: "Customer", kk: "Сатып алушы" })} />
                <Piece src={apple(item.code)} emoji={item.emoji} label={tx(item.name)} />
                <div className="min-w-0">
                  <p className="truncate text-sm">{tx(item.name)}</p>
                  <p className="text-xs text-faint">
                    {readyCount}/{order.n} · {tx({ ru: `${order.pay} вублей`, en: `${order.pay} Vubli`, kk: `${order.pay} вубль` })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={!ok}
                className="press mt-2 h-11 w-full rounded-xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
                onClick={() => void deliver(order)}
              >
                {tx({ ru: "Сдать", en: "Hand over", kk: "Беру" })}
              </button>
            </div>
          );
        })}
      </div>
      <div className="stall-table">
        <div className="stall-grid mx-auto grid grid-cols-5 gap-1.5" style={{ touchAction: "none" }}>
          {save.cells.map((cell, index) => {
            const item = isItem(cell) ? glyph(cell) : null;
            return (
              <button
                key={index}
                type="button"
                data-cell={index}
                aria-label={
                  cell && "gen" in cell
                    ? tx({ ru: "Мешок, взять вещь", en: "Bag, take a thing", kk: "Қап, зат алу" })
                    : item
                      ? `${tx(item.name)}, ${tx({ ru: "уровень", en: "level", kk: "деңгей" })} ${isItem(cell) ? cell.lv : 1}`
                      : tx({ ru: "Пустая клетка", en: "Empty cell", kk: "Бос ұяшық" })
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
                  // A drag that ended without a click must not eat the next one.
                  skipClick.current = false;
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
                  <Piece src={icon("1f392")} emoji="🎒" label="" />
                ) : null}
                {item && isItem(cell) ? (
                  <>
                    <Piece src={apple(item.code)} emoji={item.emoji} label="" />
                    <span className="absolute right-1 bottom-0.5 text-xs tabular-nums text-faint">
                      {cell.lv}
                    </span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        {held ? (
          <div className="mx-auto mt-3 max-w-md rounded-2xl border border-line bg-elev p-2.5" role="status">
            <p className="text-xs text-muted">{tx(CHAINS[held.k].name)}: {tx({ ru: "две одинаковые дают следующую", en: "two of the same make the next one", kk: "екі бірдей зат келесісін береді" })}</p>
            <ol className="mt-1.5 flex items-center justify-between gap-1">
              {CHAINS[held.k].items.map((step, i) => (
                <li key={step.code} className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-1 text-center text-[11px] leading-tight ${i + 1 === held.lv ? "bg-subtle font-semibold" : "text-muted"}`}>
                  <Piece src={apple(step.code)} emoji={step.emoji} label="" />
                  <span className="max-w-full truncate px-0.5">{tx(step.name)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-faint">
          {tx({ ru: "Нажмите мешок, чтобы достать вещь. Нажмите две одинаковые по очереди или перетащите одну на другую, и получится следующая. Сдайте заказ покупателю. В сутки прилавок платит не больше 60 вублей.", en: "Tap the bag to take a thing. Tap two of the same or drag one onto the other to make the next one. Hand the order to the customer. The stall pays up to 60 Vubli a day.", kk: "Зат алу үшін қапты басыңыз. Екі бірдейін кезекпен басыңыз не бірін екіншісіне сүйреңіз, келесісі шығады. Тапсырысты беріңіз. Сөре тәулігіне 60 вубльге дейін төлейді." })}
        </p>
        <button
          type="button"
          className="press mx-auto mt-3 block h-10 rounded-xl px-3 text-xs text-muted"
          onClick={() => {
            if (!window.confirm(tx({ ru: "Собрать стол заново? Вубли, которые уже пришли, останутся.", en: "Lay the table anew? The Vubli you already have stay.", kk: "Үстелді қайта жинау керек пе? Алынған вубль қалады." })))
              return;
            // Only the table is laid anew: the bag and the orders stay, or this button would fill the bag for free.
            const now = withEnergy(save);
            const next = { ...now, cells: fresh().cells };
            setSave(next);
            localStorage.setItem(KEY, JSON.stringify(next));
          }}
        >
          {tx({ ru: "Собрать стол заново", en: "Lay the table anew", kk: "Үстелді қайта жинау" })}
        </button>
      </div>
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
