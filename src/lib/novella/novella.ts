/** The visual novel "Белая ночь": one engine for the page, the server and, repeated in Kotlin, the app. */
export type Stat = "trust" | "passion" | "style" | "truth" | "kirill";
export type Option = { id: string; t: string; go: number; cost?: number; add?: Partial<Record<Stat, number>>; set?: string[]; hint?: string; once?: boolean; after?: number; need?: string };
export type Step =
  | { k: "say"; w?: string; e?: string; t: string; v?: string } | { k: "think"; t: string }
  | { k: "bg"; id: string; m?: string; a?: string; walk?: boolean } | { k: "sfx"; id: string }
  | { k: "come"; w: string } | { k: "leave" } | { k: "duo"; w: string } | { k: "solo" } | { k: "body"; w: string; id: string }
  | { k: "add"; s: Stat; n: number; clue?: boolean } | { k: "set"; f: string } | { k: "win"; id: string } | { k: "ending"; id: string } | { k: "finish" }
  | { k: "if"; c: string; go: number } | { k: "go"; go: number }
  | { k: "chapter"; n: number; name: string; title: string }
  | { k: "ask"; q: string; sec?: number; o: Option[] } | { k: "wear"; id: string; items: string[] };
export type Story = { v: number; steps: Step[] };

export const HAIR = ["chestnut", "black", "copper", "blonde"] as const, EYES = ["green", "blue", "brown"] as const;
export type Look = { name: string; hair: (typeof HAIR)[number]; eyes: (typeof EYES)[number] };
export const LOOK: Look = { name: "Алиса", hair: "chestnut", eyes: "green" };
/** What a dress costs once and what it gives when it is put on for the first time. */
export const DRESSES: Record<string, { cost: number; add?: Partial<Record<Stat, number>> }> = {
  trench: { cost: 0 }, emerald: { cost: 15, add: { style: 1 } }, velvet: { cost: 22, add: { style: 2, passion: 1 } }, lace: { cost: 28, add: { passion: 3, style: 2 } },
};
/** Everything is paid once in a lifetime of the account; the whole of it is less than a full collection costs. */
export const PAYS = { chapter: 5, finish: 10, ending: 10, all: 25, wins: { boat: 5, night: 10, frame: 10, alone: 10 } as Record<string, number> };
export const ENDINGS = ["two", "frame", "house", "key"] as const, WINS = Object.keys(PAYS.wins), CHAPTERS = 7;

export type Play = {
  /** The step on the screen. */ at: number; picks: string[]; stats: Record<Stat, number>; flags: string[]; wear: string; bodies: Record<string, string>;
  bg: string; m: string; a: string; who: string; mood: string; duo: string;
  chapter: number; /** How many choices were made before each chapter. */ marks: number[]; wins: string[]; ending: string; done: boolean;
};
export type Event = { sfx?: string; walk?: boolean; come?: string; leave?: boolean; stat?: Stat; n?: number; clue?: boolean; win?: string; ending?: string };

export const begin = (): Play => ({ at: -1, picks: [], stats: { trust: 0, passion: 0, style: 0, truth: 0, kirill: 0 }, flags: [], wear: "trench", bodies: { dmitry: "coat" }, bg: "", m: "", a: "", who: "", mood: "calm", duo: "", chapter: 0, marks: [], wins: [], ending: "", done: false });
export function holds(play: Play, condition: string): boolean {
  return condition.split("|").some((one) => {
    const stat = /^(\w+)>=(\d+)$/.exec(one);
    if (stat) return (play.stats[stat[1] as Stat] ?? 0) >= Number(stat[2]);
    const dress = /^wear=(\w+)$/.exec(one);
    return dress ? play.wear === dress[1] : play.flags.includes(one);
  });
}
const stops = (step: Step) => step.k === "say" || step.k === "think" || step.k === "ask" || step.k === "wear" || step.k === "chapter" || step.k === "finish";
const grow = (play: Play, add: Partial<Record<Stat, number>> | undefined, events: Event[]) => {
  for (const [stat, n] of Object.entries(add ?? {}) as [Stat, number][]) { play.stats[stat] += n; events.push({ stat, n }); }
};

/** From one place to the next where the person looks or chooses. The given play is not changed. */
function run(story: Story, from: Play, at: number, events: Event[]): Play {
  const play: Play = structuredClone(from);
  for (let guard = 0; guard < 2_000; guard += 1) {
    const step = story.steps[at];
    if (!step) throw new Error("Сюжет оборвался");
    play.at = at;
    switch (step.k) {
      case "bg": play.bg = step.id; if (step.m) play.m = step.m; play.a = step.a ?? ""; play.who = ""; play.duo = ""; if (step.walk) events.push({ walk: true }); break;
      case "sfx": events.push({ sfx: step.id }); break;
      case "come": play.who = step.w; play.mood = "calm"; events.push({ come: step.w }); break;
      case "leave": play.who = ""; play.duo = ""; events.push({ leave: true }); break;
      case "duo": play.duo = step.w; play.who = step.w; break;
      case "solo": play.duo = ""; break;
      case "body": if (step.w === "alisa") play.wear = step.id; else play.bodies[step.w] = step.id; break;
      case "add": play.stats[step.s] += step.n; events.push({ stat: step.s, n: step.n, clue: step.clue }); break;
      case "set": if (!play.flags.includes(step.f)) play.flags.push(step.f); break;
      case "win": if (!play.wins.includes(step.id)) play.wins.push(step.id); events.push({ win: step.id }); break;
      case "ending": play.ending = step.id; events.push({ ending: step.id }); break;
      case "chapter": play.chapter = step.n; play.marks[step.n] = play.picks.length; break;
      case "finish": play.done = true; break;
      case "say": if (step.w) { play.who = step.w; play.mood = step.e ?? "calm"; if (play.duo && step.w !== "alisa" && step.w !== play.duo) play.duo = ""; } break;
      case "if": if (holds(play, step.c)) { at = step.go; continue; } break;
      case "go": at = step.go; continue;
    }
    if (stops(step)) return play;
    at += 1;
  }
  throw new Error("Сюжет ходит по кругу");
}
export function start(story: Story): { play: Play; events: Event[] } { const events: Event[] = []; return { play: run(story, begin(), 0, events), events }; }
export function forward(story: Story, play: Play): { play: Play; events: Event[] } | null {
  const step = story.steps[play.at];
  if (!step || step.k === "ask" || step.k === "wear" || step.k === "finish") return null;
  const events: Event[] = [];
  return { play: run(story, play, play.at + 1, events), events };
}

export type Shown = Option & { closed: boolean };
/** The options on the screen: what was looked at is gone, what needs more is shown closed. */
export function optionsOf(story: Story, play: Play): Shown[] {
  const step = story.steps[play.at];
  if (step?.k !== "ask") return [];
  const looked = step.o.filter((one) => one.once && play.picks.includes(one.id)).length;
  return step.o.filter((one) => !(one.once && play.picks.includes(one.id)) && looked >= (one.after ?? 0)).map((one) => ({ ...one, closed: Boolean(one.need) && !holds(play, one.need!) }));
}
/** Null when there is no such choice here, it is closed or not paid for. */
export function choose(story: Story, play: Play, id: string, owned: readonly string[]): { play: Play; events: Event[] } | null {
  const step = story.steps[play.at], events: Event[] = [];
  const next = structuredClone(play);
  if (step?.k === "wear") {
    const dress = DRESSES[id];
    if (!dress || !step.items.includes(id) || (dress.cost && !owned.includes(`wear-${id}`))) return null;
    next.wear = id; next.picks.push(id);
    if (!next.flags.includes(`worn-${id}`)) { next.flags.push(`worn-${id}`); grow(next, dress.add, events); }
    return { play: run(story, next, play.at + 1, events), events };
  }
  const one = optionsOf(story, play).find((item) => item.id === id);
  if (!one || one.closed || (one.cost && !owned.includes(one.id))) return null;
  next.picks.push(id);
  grow(next, one.add, events);
  for (const flag of one.set ?? []) if (!next.flags.includes(flag)) next.flags.push(flag);
  return { play: run(story, next, one.go, events), events };
}
/** The same road again: up to [at] when the road passes it, otherwise up to the last choice. Null when some choice could not be made. */
export function replay(story: Story, picks: readonly string[], owned: readonly string[], at = -1): Play | null {
  let play = start(story).play;
  for (const pick of picks) {
    let next: ReturnType<typeof forward>;
    while ((next = forward(story, play))) play = next.play;
    const made = choose(story, play, pick, owned);
    if (!made) return null;
    play = made.play;
  }
  if (at < 0 || play.at === at) return play;
  for (let far = play, next = forward(story, far); next; next = forward(story, far)) { far = next.play; if (far.at === at) return far; }
  return play;
}
export function costOf(story: Story, id: string): number {
  if (id.startsWith("wear-")) return DRESSES[id.slice(5)]?.cost ?? 0;
  for (const step of story.steps) if (step.k === "ask") for (const one of step.o) if (one.id === id) return one.cost ?? 0;
  return 0;
}
export const titleOf = (story: Story, id: string) => {
  if (id.startsWith("wear-")) return "наряд";
  for (const step of story.steps) if (step.k === "ask") for (const one of step.o) if (one.id === id) return one.t.slice(0, 60);
  return "";
};
export function cleanLook(value: unknown): Look {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const name = typeof raw.name === "string" ? raw.name.replace(/[^\p{L} -]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16) : "";
  return { name: name || LOOK.name, hair: HAIR.find((one) => one === raw.hair) ?? LOOK.hair, eyes: EYES.find((one) => one === raw.eyes) ?? LOOK.eyes };
}
export const say = (text: string, look: Look) => text.replaceAll("{name}", look.name);

const STATS = new Set(["trust", "passion", "style", "truth", "kirill"]);
/** Reads the script of a writer. Throws with the number of the line, so a mistake never reaches a reader. */
export function compile(text: string): Story {
  const steps: Step[] = [], labels = new Map<string, number>(), later: { line: number; name: string; put: (at: number) => void }[] = [];
  const bad = (line: number, words: string): never => { throw new Error(`Строка ${line}: ${words}`); };
  const link = (line: number, name: string, put: (at: number) => void) => later.push({ line, name, put });
  const effects = (line: number, words: string, one: Option) => {
    for (const part of words.split(/,\s*(?=(?:trust|passion|style|truth|kirill|set|cost|hint|once|after|need)\b)/).map((item) => item.trim()).filter(Boolean)) {
      const [name, ...rest] = part.split(" "), value = rest.join(" ");
      if (STATS.has(name!)) (one.add ??= {})[name as Stat] = Number(value);
      else if (name === "set") (one.set ??= []).push(value);
      else if (name === "cost" || name === "after") one[name] = Number(value);
      else if (name === "hint" || name === "need") one[name] = value;
      else if (name === "once") one.once = true;
      else bad(line, `не понял «${part}»`);
    }
  };
  let ask: Extract<Step, { k: "ask" }> | null = null;
  text.split("\n").forEach((raw, index) => {
    const line = index + 1, row = raw.trim();
    if (!row) return;
    const words = row.split(/\s+/);
    if (row.startsWith("- ")) {
      const found = /^- \[([\w-]+)\] (.+?)(?: \| (.+?))? -> ([\w-]+)$/.exec(row) ?? bad(line, "выбор");
      const one: Option = { id: found[1]!, t: found[2]!, go: -1 };
      if (found[3]) effects(line, found[3], one);
      if (!ask) bad(line, "выбор без вопроса"); else ask.o.push(one);
      link(line, found[4]!, (at) => { one.go = at; });
      return;
    }
    ask = null;
    if (row.startsWith("# ")) { const [n, name, title] = row.slice(2).split("|").map((part) => part.trim()); steps.push({ k: "chapter", n: Number(n), name: name!, title: title! }); }
    else if (row.startsWith("= ")) { const name = row.slice(2).trim(); if (labels.has(name)) bad(line, `метка ${name} повторяется`); labels.set(name, steps.length); }
    else if (row.startsWith("? ")) { const [q, sec] = row.slice(2).split(" | "); ask = { k: "ask", q: q!.trim(), ...(sec ? { sec: Number(sec) } : {}), o: [] }; steps.push(ask); }
    else if (row.startsWith("> ")) steps.push({ k: "say", t: row.slice(2) });
    else if (row.startsWith("think: ")) steps.push({ k: "think", t: row.slice(7) });
    else if (row.startsWith("!")) steps.push({ k: "sfx", id: row.slice(1) });
    else if (/^\w+ \w+(?: ~\w+)?: /.test(row)) { const found = /^(\w+) (\w+)(?: ~(\w+))?: (.+)$/.exec(row)!; steps.push({ k: "say", w: found[1], e: found[2], t: found[4]!, ...(found[3] ? { v: found[3] } : {}) }); }
    else if (words[0] === "bg") { const step: Step = { k: "bg", id: words[1]! }; for (const word of words.slice(2)) { if (word === "walk") step.walk = true; else if (word.startsWith("m=")) step.m = word.slice(2); else if (word.startsWith("a=")) step.a = word.slice(2); else bad(line, word); } steps.push(step); }
    else if (words[0] === "come" || words[0] === "duo") steps.push({ k: words[0], w: words[1]! });
    else if (words[0] === "leave" || words[0] === "solo" || words[0] === "finish") steps.push({ k: words[0] });
    else if (words[0] === "body") steps.push({ k: "body", w: words[1]!, id: words[2]! });
    else if (words[0] === "clue") steps.push({ k: "add", s: "truth", n: Number(words[1]), clue: true });
    else if (STATS.has(words[0]!)) steps.push({ k: "add", s: words[0] as Stat, n: Number(words[1]) });
    else if (words[0] === "set") steps.push({ k: "set", f: words[1]! });
    else if (words[0] === "win" || words[0] === "ending") steps.push({ k: words[0], id: words[1]! });
    else if (words[0] === "wear") steps.push({ k: "wear", id: words[1]!, items: words.slice(2) });
    else if (words[0] === "go") { const step: Step = { k: "go", go: -1 }; steps.push(step); link(line, words[1]!, (at) => { step.go = at; }); }
    else if (words[0] === "if") { const step: Step = { k: "if", c: words[1]!, go: -1 }; steps.push(step); link(line, words[3] ?? words[2]!, (at) => { step.go = at; }); }
    else bad(line, `не понял «${row.slice(0, 40)}»`);
  });
  for (const { line, name, put } of later) put(labels.get(name) ?? bad(line, `нет метки ${name}`));
  return { v: 1, steps };
}
