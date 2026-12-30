import book from "./career.json" with { type: "json" };

/**
 * "Карьера во Fusion Catering": the rules of the tapper. No database and no page here.
 * The page runs the same functions at once, the server runs them again and its answer is the truth. The app keeps a copy (leisure/Career.kt, career.json).
 */
export type Words = { ru: string; en: string; kk: string };
export type Gain = "cash" | "heart" | "drive";
export type Mood = "joy" | "laugh" | "cry";
type Choice = { gain: Gain; text: Words };
/** Where the figure bends, percent of the picture: the hip, the edges of the legs, the line between them above and below, both eyes and the mouth with half of their widths. */
export type Rig = { hip: number; l: number; r: number; mid: number; foot: number; eyes: number[]; mouth: number[]; skin: string; lip: string };
export type Stage = { name: Words; base: number; goal: number; vub: number; room: string; title: Words; text: Words; a?: Choice; b?: Choice; rig: Rig; /** The notes of Vova. */ pages: (Words & { mood: Mood })[] };
export type Upgrade = { id: string; kind: "tap" | "rate" | "crit" | "rush" | "shift"; stage: number; value: number; cost: number; grow: number; max: number; name: Words };
export type Gear = { id: string; stage: number; cost: number; name: Words };
export const STAGES = book.stages as Stage[];
export const UPGRADES = book.upgrades as Upgrade[];
export const GEAR = book.gear as Gear[];
export const ORDERS = book.orders as Words[];
export const ENDS = book.ends as { heart: Words; drive: Words };

export const careerFace = (stage: number) => `/career/v${String(stage).padStart(2, "0")}.webp`;

export type Career = {
  stage: number; /** Earned at this place. */ xp: number; cash: number; total: number; taps: number;
  up: Record<string, number>; gear: string[]; heart: number; drive: number; branches: number;
  /** The moment the sums belong to, ms. */ at: number;
  /** Taps the server still believes: a finger is quick, but not endless. */ room: number;
  orders: number; orderAt: number;
  day: string; did: [taps: number, orders: number, buys: number]; paid: boolean;
};
export type Act = { t: "buy" | "gear"; id: string } | { t: "up"; pick: "a" | "b" } | { t: "order" } | { t: "day" } | { t: "branch" };

export const TAPS_A_SECOND = 14;
export const ROOM = 2_800;
export const RUSH = { every: 200, from: 150, power: 3 } as const;
export const CRIT = { every: 20, power: 8 } as const;
export const DAY_GOALS = [400, 5, 3] as const;
export const DAY_VUB = 10;
export const ORDER_GAP = 40_000;
export const VIP_EVERY = 7;
const HOUR = 3_600_000;

export const freshCareer = (now: number): Career => ({ stage: 1, xp: 0, cash: 0, total: 0, taps: 0, up: {}, gear: [], heart: 0, drive: 0, branches: 0, at: now, room: 60, orders: 0, orderAt: now + 20_000, day: "", did: [0, 0, 0], paid: false });

export const stageOf = (s: Career) => STAGES[s.stage - 1]!;
const level = (s: Career, id: string) => s.up[id] ?? 0;
const sum = (s: Career, kind: Upgrade["kind"]) => UPGRADES.reduce((all, one) => (one.kind === kind ? all + level(s, one.id) * one.value * (kind === "rate" ? STAGES[one.stage - 1]!.base : 1) : all), 0);
const boost = (s: Career) => (1 + 0.1 * s.gear.length) * (1 + 0.25 * s.branches);
export const perTap = (s: Career) => stageOf(s).base * (1 + sum(s, "tap")) * boost(s) * (1 + 0.04 * s.drive);
export const perSecond = (s: Career) => sum(s, "rate") * boost(s) * (1 + 0.04 * s.heart);
export const critEvery = (s: Career) => CRIT.every - sum(s, "crit");
export const rushPower = (s: Career) => RUSH.power + sum(s, "rush");
/** How long the team works without Vova. */
export const awayMs = (s: Career) => (2 + sum(s, "shift")) * HOUR;
export const rushing = (taps: number) => taps % RUSH.every >= RUSH.from;
/** What the tap number [taps] brings. */
export const tapPay = (s: Career, taps: number) => perTap(s) * (taps % critEvery(s) === 0 ? CRIT.power : 1) * (rushing(taps) ? rushPower(s) : 1);

export const upgradeCost = (s: Career, one: Upgrade) => Math.round(one.cost * STAGES[one.stage - 1]!.base * one.grow ** level(s, one.id));
export const gearCost = (one: Gear) => one.cost * STAGES[one.stage - 1]!.base;
export const orderPay = (s: Career) => (perTap(s) * 25 + perSecond(s) * 45) * ((s.orders + 1) % VIP_EVERY === 0 ? 4 : 1);
export const dayPay = (s: Career) => perTap(s) * 150 + perSecond(s) * 300;
export const dayDone = (s: Career) => DAY_GOALS.every((goal, at) => s.did[at]! >= goal);
export const ready = (s: Career) => s.xp >= stageOf(s).goal;
/** The parts of the bar where Vova writes a note. */
export const PAGE_AT = [.3, .65] as const;
/** How many notes of the chapter [at] can be read. */
export const pagesOpen = (s: Career, at: number) => at < s.stage - 1 || s.branches > 0 ? PAGE_AT.length : at === s.stage - 1 ? PAGE_AT.filter((part) => s.xp >= stageOf(s).goal * part).length : 0;
export const notesOpen = (s: Career) => STAGES.reduce((sum, _, at) => sum + pagesOpen(s, at), 0);

const earn = (s: Career, amount: number): Career => ({ ...s, xp: s.xp + amount, cash: s.cash + amount, total: s.total + amount });
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The sums up to this moment: the team first, then the taps that are believed. */
export function settle(old: Career, now: number, taps: number): Career {
  const passed = Math.max(0, now - old.at);
  const day = utcDay(now);
  const room = Math.min(ROOM, old.room + (passed / 1000) * TAPS_A_SECOND);
  const count = Math.max(0, Math.min(Math.floor(taps), Math.floor(room)));
  let gained = (perSecond(old) * Math.min(passed, awayMs(old))) / 1000;
  if (count) {
    const one = perTap(old), every = critEvery(old), rush = rushPower(old);
    for (let n = old.taps + 1; n <= old.taps + count; n += 1) gained += one * (n % every === 0 ? CRIT.power : 1) * (rushing(n) ? rush : 1);
  }
  const did: Career["did"] = old.day === day ? [old.did[0] + count, old.did[1], old.did[2]] : [count, 0, 0];
  return { ...earn(old, gained), at: Math.max(now, old.at), room: room - count, taps: old.taps + count, day, did, paid: old.day === day && old.paid };
}

/** Null: it cannot be done now, so nothing changes. */
export function act(s: Career, what: Act, now: number, random: () => number = Math.random): Career | null {
  switch (what.t) {
    case "buy": {
      const one = UPGRADES.find((item) => item.id === what.id);
      if (!one || one.stage > s.stage || level(s, one.id) >= one.max) return null;
      const cost = upgradeCost(s, one);
      return s.cash < cost ? null : { ...s, cash: s.cash - cost, up: { ...s.up, [one.id]: level(s, one.id) + 1 }, did: [s.did[0], s.did[1], s.did[2] + 1] };
    }
    case "gear": {
      const one = GEAR.find((item) => item.id === what.id);
      if (!one || one.stage > s.stage || s.gear.includes(one.id) || s.cash < gearCost(one)) return null;
      return { ...s, cash: s.cash - gearCost(one), gear: [...s.gear, one.id], did: [s.did[0], s.did[1], s.did[2] + 1] };
    }
    case "up": {
      const next = STAGES[s.stage], pick = next?.[what.pick];
      if (!next || !pick || !ready(s)) return null;
      const grown = { ...s, stage: s.stage + 1, xp: 0 };
      if (pick.gain === "cash") return { ...grown, cash: grown.cash + next.base * 60 };
      return pick.gain === "heart" ? { ...grown, heart: s.heart + 1 } : { ...grown, drive: s.drive + 1 };
    }
    case "order": return now < s.orderAt ? null : { ...earn(s, orderPay(s)), orders: s.orders + 1, orderAt: now + ORDER_GAP + Math.floor(random() * ORDER_GAP), did: [s.did[0], s.did[1] + 1, s.did[2]] };
    case "day": return !dayDone(s) || s.paid ? null : { ...earn(s, dayPay(s)), paid: true };
    // A new city starts from the lamp post again, but everything earns more for good.
    case "branch": return s.stage < STAGES.length || !ready(s) ? null : { ...freshCareer(now), total: s.total, taps: s.taps, orders: s.orders, branches: s.branches + 1, room: s.room, day: s.day, did: s.did, paid: s.paid, orderAt: s.orderAt };
  }
}

/** A save from the table: whatever is broken in it becomes a fresh value, not an error. */
export function readCareer(value: unknown, now: number): Career {
  const row = value && typeof value === "object" ? (value as Partial<Record<keyof Career, unknown>>) : {};
  const base = freshCareer(now);
  const num = (key: keyof Career, low = 0, high = 1e300) => { const n = Number(row[key] ?? base[key]); return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : (base[key] as number); };
  const up: Career["up"] = {};
  for (const one of UPGRADES) { const n = Number((row.up as Career["up"] | undefined)?.[one.id] ?? 0); if (Number.isInteger(n) && n > 0) up[one.id] = Math.min(one.max, n); }
  const did = Array.isArray(row.did) ? row.did : [];
  const count = (at: number) => Math.max(0, Math.floor(Number(did[at]) || 0));
  return {
    stage: Math.floor(num("stage", 1, STAGES.length)), xp: num("xp"), cash: num("cash"), total: num("total"), taps: Math.floor(num("taps")), up,
    gear: GEAR.filter((one) => Array.isArray(row.gear) && row.gear.includes(one.id)).map((one) => one.id),
    heart: num("heart"), drive: num("drive"), branches: num("branches"), at: num("at", 0, now), room: num("room", 0, ROOM),
    orders: num("orders"), orderAt: num("orderAt", 0, now + ORDER_GAP * 2), day: typeof row.day === "string" ? row.day : "", did: [count(0), count(1), count(2)], paid: row.paid === true,
  };
}

export function readActs(value: unknown): Act[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).flatMap((raw): Act[] => {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    if ((row.t === "buy" || row.t === "gear") && typeof row.id === "string") return [{ t: row.t, id: row.id.slice(0, 20) }];
    if (row.t === "up") return [{ t: "up", pick: row.pick === "b" ? "b" : "a" }];
    return row.t === "order" || row.t === "day" || row.t === "branch" ? [{ t: row.t }] : [];
  });
}

const STEPS: readonly (readonly [number, Words])[] = [[1e15, { ru: " квдрлн", en: "Q", kk: " квдрлн" }], [1e12, { ru: " трлн", en: "T", kk: " трлн" }], [1e9, { ru: " млрд", en: "B", kk: " млрд" }], [1e6, { ru: " млн", en: "M", kk: " млн" }], [1e4, { ru: " тыс.", en: "K", kk: " мың" }]];
/** 12 340 000 reads as "12,3 млн". */
export function money(value: number, lang: keyof Words): string {
  const step = STEPS.find(([from]) => value >= from);
  if (!step) return Math.floor(value).toLocaleString(lang === "en" ? "en-US" : "ru-RU");
  const by = step[0] === 1e4 ? 1e3 : step[0], part = value / by, text = part >= 100 ? String(Math.floor(part)) : (Math.floor(part * 10) / 10).toString();
  return (lang === "en" ? text : text.replace(".", ",")) + step[1][lang];
}
