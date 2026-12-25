import { after, plain, type Block, type Item, type Run, type Slide } from "./blocks.ts";
import { fit, type Picture } from "./picture.ts";
import { heightOf, wrap, type Para } from "./text.ts";
import type { Theme } from "./theme.ts";

/** One slide as shapes on a 960 × 540 sheet. PDF and PowerPoint draw the same scene. */
export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string }
  | { t: "text"; x: number; y: number; w: number; h: number; paras: Para[]; valign?: "top" | "middle" | "bottom"; role?: "title" | "page" }
  | { t: "image"; x: number; y: number; w: number; h: number; picture: Picture; alt: string }
  | { t: "table"; x: number; y: number; w: number; cols: number[]; rows: { h: number; cells: Para[] }[]; pad: number; headFill: string; line: string };
export type Scene = { bg: string; shapes: Shape[]; title: string };
export type Deck = { title: string; subtitle: string; author: string; slides: Slide[]; theme: Theme; pictures: Map<string, Picture> };

export const W = 960, H = 540;
const X = 56, WIDE = W - X * 2, FOOT = 34;
const GAP = 14;

type Box = { x: number; y: number; w: number; h: number };
type TextBlock = Extract<Block, { t: "text" | "list" | "quote" | "code" | "heading" }>;
const isText = (block: Block): block is TextBlock => ["text", "list", "quote", "code", "heading"].includes(block.t);

function paras(blocks: Block[], size: number, theme: Theme): Para[] {
  const out: Para[] = [];
  for (const block of blocks) {
    if (block.t === "heading") out.push({ runs: block.runs.map((run) => ({ ...run, b: true })), size: size * 1.12, color: theme.ink, after: size * 0.35, lead: 1.25 });
    else if (block.t === "text") out.push({ runs: block.runs, size, color: theme.ink, after: size * 0.7 });
    else if (block.t === "quote") out.push({ runs: block.runs.map((run) => ({ ...run, i: true })), size, color: theme.muted, after: size * 0.7, indent: size });
    else if (block.t === "code") for (const line of block.text.split("\n")) out.push({ runs: [{ text: line.replace(/ /g, "\u00a0") || "\u00a0", code: true }], size: size * 0.8, color: theme.ink, lead: 1.3 });
    else if (block.t === "list") for (const item of block.items) out.push({ runs: item.runs, size: item.level ? size * 0.9 : size, color: theme.ink, mark: item.mark, markColor: theme.accent, indent: item.level * size * 1.2, after: size * 0.5 });
  }
  return out;
}

/** «**Тариф** — описание»: the bold start is a name of its own. */
function named(item: Item): { name: string; rest: Run[] } | null {
  const first = item.runs[0];
  if (item.level || !first?.b) return null;
  const name = first.text.replace(/[\s:.—–-]+$/, "").trim();
  const rest = after(item.runs, first.text.length);
  const lead = /^[\s:.—–-]+/.exec(plain(rest))?.[0].length ?? 0;
  return name ? { name, rest: after(rest, lead) } : null;
}

function cards(block: Block): { name: string; rest: Run[] }[] | null {
  if (block.t !== "list" || block.items.length < 2 || block.items.length > 6) return null;
  const list = block.items.map(named);
  if (!list.every((item) => item !== null)) return null;
  const items = list as { name: string; rest: Run[] }[];
  return items.every((item) => plain(item.rest).trim() && item.name.length <= 46 && plain(item.rest).length <= 190) ? items : null;
}

const isFigure = (name: string) => /\d/.test(name) && name.length <= 14;

class Sheet {
  shapes: Shape[] = [];
  readonly deck: Deck;
  constructor(deck: Deck) { this.deck = deck; }
  text(box: Box, list: Para[], valign: "top" | "middle" | "bottom" = "top", role?: "title" | "page") { if (list.length) this.shapes.push({ t: "text", ...box, paras: list, valign, ...(role ? { role } : {}) }); }
  rect(box: Box, fill: string) { this.shapes.push({ t: "rect", ...box, fill }); }
}

/** Largest type that still fits, between the two sizes. Null when even the smallest does not. */
function sized(make: (size: number) => Para[], box: { w: number; h: number }, big: number, small: number): Para[] | null {
  for (let size = big; size >= small; size -= 1) { const list = make(size); if (heightOf(list, box.w) <= box.h) return list; }
  return null;
}

function drawCards(sheet: Sheet, list: { name: string; rest: Run[] }[], box: Box): boolean {
  const { theme } = sheet.deck;
  const figures = list.every((item) => isFigure(item.name));
  const cols = list.length <= 3 ? list.length : list.length === 4 ? (figures ? 4 : 2) : 3;
  const rows = Math.ceil(list.length / cols);
  const w = (box.w - GAP * (cols - 1)) / cols, pad = 20;
  const limit = (box.h - GAP * (rows - 1)) / rows;
  const longest = Math.max(...list.map((item) => item.name.length));
  for (let size = figures ? 20 : 21; size >= 12; size -= 1) {
    const build = (item: { name: string; rest: Run[] }): Para[] => [
      { runs: [{ text: item.name, b: true }], size: figures ? Math.min(52, ((w - pad * 2) / Math.max(4, longest)) * 1.55) : size * 1.15, color: figures ? theme.accent : theme.ink, lead: 1.2, after: size * 0.45 },
      { runs: item.rest, size, color: figures ? theme.ink : theme.muted, lead: 1.35 },
    ];
    const all = list.map(build);
    const tallest = Math.max(...all.map((item) => heightOf(item, w - pad * 2)));
    if (tallest + pad * 2 > limit) continue;
    const h = Math.min(limit, Math.max(tallest + pad * 2, rows === 1 ? 230 : 176));
    all.forEach((item, i) => {
      const row = Math.floor(i / cols), inRow = Math.min(cols, list.length - row * cols);
      const width = (box.w - GAP * (inRow - 1)) / inRow;
      const at = { x: box.x + (i % cols) * (width + GAP), y: box.y + row * (h + GAP), w: width, h };
      sheet.rect(at, theme.soft);
      sheet.text({ x: at.x + pad, y: at.y + pad, w: at.w - pad * 2, h: at.h - pad * 2 }, item, "top");
    });
    return true;
  }
  return false;
}

function columns(blocks: Block[]): { head: Run[]; body: Block[] }[] | null {
  if (blocks[0]?.t !== "heading") return null;
  const list: { head: Run[]; body: Block[] }[] = [];
  for (const block of blocks) {
    if (block.t === "heading") list.push({ head: block.runs, body: [] });
    else if (isText(block)) list.at(-1)!.body.push(block);
    else return null;
  }
  return list.length >= 2 && list.length <= 3 && list.every((item) => item.body.length) ? list : null;
}

function drawColumns(sheet: Sheet, list: { head: Run[]; body: Block[] }[], box: Box): boolean {
  const { theme } = sheet.deck, pad = 20, w = (box.w - GAP * (list.length - 1)) / list.length;
  for (let size = 21; size >= 12; size -= 1) {
    const all = list.map((item): Para[] => [{ runs: item.head.map((run) => ({ ...run, b: true })), size: size * 1.2, color: theme.accent, lead: 1.25, after: size * 0.6 }, ...paras(item.body, size, theme)]);
    const tallest = Math.max(...all.map((item) => heightOf(item, w - pad * 2)));
    if (tallest + pad * 2 > box.h) continue;
    const h = Math.min(box.h, Math.max(290, tallest + pad * 2));
    all.forEach((item, i) => {
      const x = box.x + i * (w + GAP);
      sheet.rect({ x, y: box.y, w, h }, theme.soft);
      sheet.text({ x: x + pad, y: box.y + pad, w: w - pad * 2, h: h - pad * 2 }, item);
    });
    return true;
  }
  return false;
}

/** Column widths by content, so a long description gets the room and a number does not. */
export function columnWidths(block: Extract<Block, { t: "table" }>, width: number, size: number): number[] {
  const measure = (runs: Run[]) => Math.max(...wrap({ runs, size }, 100_000).map((line) => line.w));
  const word = (runs: Run[]) => Math.max(0, ...plain(runs).split(/\s+/).map((part) => wrap({ runs: [{ text: part, b: true }], size }, 100_000)[0]!.w));
  const all = [block.head, ...block.rows.slice(0, 60)], pad = 20;
  const want = block.head.map((_, n) => Math.min(width * 0.6, Math.max(...all.map((row) => measure(row[n] ?? [])))) + pad);
  const least = block.head.map((_, n) => Math.min(width / block.head.length, Math.max(...all.map((row) => word(row[n] ?? []))) + pad));
  const sum = want.reduce((a, b) => a + b, 0);
  if (sum <= width) return want.map((value) => value + ((width - sum) * value) / sum);
  const floor = least.reduce((a, b) => a + b, 0), extra = want.map((value, n) => Math.max(0, value - least[n]!)), total = extra.reduce((a, b) => a + b, 0) || 1;
  return least.map((value, n) => value + (Math.max(0, width - floor) * extra[n]!) / total);
}

export function tableRows(block: Extract<Block, { t: "table" }>, cols: number[], size: number, theme: Theme, pad: number): { h: number; cells: Para[] }[] {
  const numeric = block.head.map((_, n) => block.align[n] === "l" && block.rows.length > 0 && block.rows.every((row) => !plain(row[n]!).trim() || /^[\s\d.,+\-–—%₸₽$€×~≈<>]+(?:\s?(?:₸|₽|%|тг|руб\.?|kg|кг|км|м|шт\.?))?$/.test(plain(row[n]!))));
  return [block.head, ...block.rows].map((row, r) => {
    const list = row.map((runs, n): Para => ({ runs: r ? runs : runs.map((run) => ({ ...run, b: true })), size, color: theme.ink, lead: 1.3, align: numeric[n] ? "r" : block.align[n] ?? "l" }));
    return { cells: list, h: Math.max(...list.map((para, n) => heightOf([para], cols[n]! - 20))) + pad * 2 };
  });
}

/** Draws what fits and returns the rows that did not. */
function drawTable(sheet: Sheet, block: Extract<Block, { t: "table" }>, box: Box): { used: number; rest: Block | null } {
  const { theme } = sheet.deck;
  const make = (size: number) => { const cols = columnWidths(block, box.w, size), pad = size * (block.rows.length <= 5 ? 0.8 : 0.5); return { cols, pad, rows: tableRows(block, cols, size, theme, pad) }; };
  let size = block.rows.length <= 5 ? 19 : 17, made = make(size);
  const total = () => made.rows.reduce((sum, row) => sum + row.h, 0);
  while (total() > box.h && size > 12) { size -= 1; made = make(size); }
  let h = 0, count = 0;
  while (count < made.rows.length && (h + made.rows[count]!.h <= box.h || count < 2)) { h += made.rows[count]!.h; count += 1; }
  sheet.shapes.push({ t: "table", x: box.x, y: box.y, w: box.w, cols: made.cols, rows: made.rows.slice(0, count), pad: made.pad, headFill: theme.soft, line: theme.line });
  return { used: h, rest: count < made.rows.length ? { ...block, rows: block.rows.slice(count - 1) } : null };
}

export function drawBars(block: Extract<Block, { t: "chart" }>, box: Box, theme: Theme): { shapes: Shape[]; used: number } {
  const shapes: Shape[] = [];
  let y = box.y;
  const size = Math.min(18, Math.max(11, box.w / 45));
  if (block.title) { shapes.push({ t: "text", x: box.x, y, w: box.w, h: size * 1.6, paras: [{ runs: [{ text: block.title, b: true }], size, color: theme.ink }] }); y += size * 2; }
  const step = Math.min(62, (box.y + box.h - y) / block.bars.length), thick = Math.min(32, step * 0.6);
  const width = (text: string) => wrap({ runs: [{ text }], size }, 100_000)[0]!.w;
  const label = Math.min(box.w * 0.34, Math.max(...block.bars.map((bar) => width(bar.label))) + 16), value = Math.max(...block.bars.map((bar) => width(bar.text))) + 14;
  const max = Math.max(...block.bars.map((bar) => Math.abs(bar.value))) || 1, room = box.w - label - value;
  for (const bar of block.bars) {
    const w = Math.max(2, (Math.abs(bar.value) / max) * room);
    let text = bar.label;
    while (text.length > 4 && width(text) > label - 14) text = `${text.slice(0, -2).trimEnd()}…`;
    shapes.push({ t: "text", x: box.x, y, w: label - 8, h: step, valign: "middle", paras: [{ runs: [{ text }], size, color: theme.ink }] });
    shapes.push({ t: "rect", x: box.x + label, y: y + (step - thick) / 2, w, h: thick, fill: theme.bars });
    shapes.push({ t: "text", x: box.x + label + w + 8, y, w: value, h: step, valign: "middle", paras: [{ runs: [{ text: bar.text, b: true }], size, color: theme.ink }] });
    y += step;
  }
  return { shapes, used: y - box.y };
}

/** Splits text that is too long for one slide between blocks or list items. */
function takeText(blocks: Block[], box: { w: number; h: number }, size: number, theme: Theme): { now: Block[]; rest: Block[] } {
  const now: Block[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    if (heightOf(paras([...now, block], size, theme), box.w) <= box.h) { now.push(block); continue; }
    if (block.t === "list") {
      let n = block.items.length;
      while (n > 0 && heightOf(paras([...now, { ...block, items: block.items.slice(0, n) }], size, theme), box.w) > box.h) n -= 1;
      if (!n && !now.length) n = 1;
      if (n) now.push({ ...block, items: block.items.slice(0, n) });
      const left = block.items.slice(n);
      return { now, rest: [...(left.length ? [{ ...block, items: left }] : []), ...blocks.slice(i + 1)] };
    }
    if (block.t === "text") {
      const parts = plain(block.runs).length > 200 ? sentences(block.runs) : [];
      let n = parts.length;
      const join = (list: Run[][]): Block => ({ t: "text", runs: list.flat() });
      while (n > 0 && heightOf(paras([...now, join(parts.slice(0, n))], size, theme), box.w) > box.h) n -= 1;
      if (n) { now.push(join(parts.slice(0, n))); return { now, rest: [join(parts.slice(n)), ...blocks.slice(i + 1)] }; }
    }
    if (block.t === "code") {
      const lines = block.text.split("\n");
      let n = lines.length;
      while (n > 0 && heightOf(paras([...now, { t: "code", text: lines.slice(0, n).join("\n") }], size, theme), box.w) > box.h) n -= 1;
      if (n) { now.push({ t: "code", text: lines.slice(0, n).join("\n") }); return { now, rest: [{ t: "code", text: lines.slice(n).join("\n") }, ...blocks.slice(i + 1)] }; }
    }
    if (!now.length) { now.push(block); i += 1; }
    // A subheading left at the bottom belongs to what follows.
    const tail = now.length > 1 && now.at(-1)!.t === "heading" ? [now.pop()!] : [];
    return { now, rest: [...tail, ...blocks.slice(i)] };
  }
  return { now, rest: [] };
}

function sentences(runs: Run[]): Run[][] {
  const text = plain(runs), cuts = [...text.matchAll(/[.!?…]\s+(?=[\p{Lu}\d«"])/gu)].map((match) => match.index + match[0].length);
  const edges = [0, ...cuts, text.length];
  return edges.slice(0, -1).map((from, i) => {
    let left = edges[i + 1]! - from;
    return after(runs, from).flatMap((run) => { if (left <= 0) return []; const part = run.text.slice(0, left); left -= part.length; return [{ ...run, text: part }]; });
  });
}

function drawText(sheet: Sheet, blocks: Block[], box: Box): Block[] {
  const { theme } = sheet.deck;
  const only = blocks.length === 1 ? blocks[0]! : null;
  if (only?.t === "quote") {
    const list = sized((size) => [{ runs: only.runs, size, color: theme.ink, lead: 1.35 }], { w: box.w * 0.86, h: box.h }, 32, 16);
    if (list) { sheet.text({ ...box, w: box.w * 0.86 }, list, "middle"); return []; }
  }
  const short = only?.t === "list" && only.items.length >= 8 && only.items.every((item) => plain(item.runs).length <= 70);
  if (short && box.w > 600) {
    const half = Math.ceil(only.items.length / 2), w = (box.w - 40) / 2;
    const sides = [only.items.slice(0, half), only.items.slice(half)].map((items): Block[] => [{ ...only, items }]);
    for (let size = 20; size >= 14; size -= 1) {
      const lists = sides.map((side) => paras(side, size, theme));
      if (lists.some((list) => heightOf(list, w) > box.h)) continue;
      lists.forEach((list, i) => sheet.text({ x: box.x + i * (w + 40), y: box.y, w, h: box.h }, list));
      return [];
    }
  }
  const make = (size: number) => paras(blocks, size, theme);
  const list = sized(make, box, 24, 15);
  if (list) { sheet.text(box, list); return []; }
  const { now, rest } = takeText(blocks, box, 16, theme);
  sheet.text(box, sized((size) => paras(now, size, theme), box, 18, 9) ?? paras(now, 9, theme));
  return rest;
}

/** Fills the body of one slide and returns the blocks that need another one. */
function drawBody(sheet: Sheet, blocks: Block[], box: Box): Block[] {
  const { theme, pictures } = sheet.deck;
  const images = blocks.flatMap((block) => (block.t === "image" && pictures.has(block.src) ? [{ alt: block.alt, picture: pictures.get(block.src)! }] : []));
  const rest = blocks.filter((block) => block.t !== "image" && block.t !== "break");
  if (images.length && rest.length) {
    const side = Math.min(box.w * 0.46, Math.max(...images.slice(0, 2).map((item) => fit(item.picture, box.w * 0.46, images.length > 1 ? (box.h - GAP) / 2 : box.h).w)));
    const list = images.slice(0, 2), sizes = list.map((item) => fit(item.picture, side, (box.h - GAP * (list.length - 1)) / list.length));
    let y = box.y;
    list.forEach((item, i) => { sheet.shapes.push({ t: "image", x: box.x + box.w - side, y, ...sizes[i]!, picture: item.picture, alt: item.alt }); y += sizes[i]!.h + GAP; });
    const left = drawBody(sheet, rest, { ...box, w: box.w - side - 32 });
    return [...left, ...images.slice(2).map((item): Block => ({ t: "image", src: [...pictures].find(([, value]) => value === item.picture)![0], alt: item.alt }))];
  }
  if (images.length) {
    const list = images.slice(0, 3), w = (box.w - GAP * (list.length - 1)) / list.length;
    const sizes = list.map((item) => fit(item.picture, w, box.h)), total = sizes.reduce((sum, size) => sum + size.w, 0) + GAP * (list.length - 1);
    let x = box.x + (box.w - total) / 2;
    list.forEach((item, i) => { sheet.shapes.push({ t: "image", x, y: box.y + (box.h - sizes[i]!.h) / 2, ...sizes[i]!, picture: item.picture, alt: item.alt }); x += sizes[i]!.w + GAP; });
    return images.slice(3).map((item): Block => ({ t: "image", src: [...pictures].find(([, value]) => value === item.picture)![0], alt: item.alt }));
  }
  const split = columns(rest);
  if (split && box.w > 600 && drawColumns(sheet, split, box)) return [];
  if (rest.every(isText)) {
    const last = rest.at(-1)!, group = cards(last), before = rest.slice(0, -1);
    if (group && before.length <= 1 && (box.w > 600 || group.length <= 2)) {
      const intro = before.length ? sized((size) => paras(before, size, theme), { w: box.w, h: 90 }, 19, 15) : [];
      if (intro) {
        const top = intro.length ? heightOf(intro, box.w) + 18 : 0;
        const mark = sheet.shapes.length;
        if (intro.length) sheet.text({ ...box, h: top }, intro);
        if (drawCards(sheet, group, { ...box, y: box.y + top, h: box.h - top })) return [];
        sheet.shapes.length = mark;
      }
    }
    return drawText(sheet, rest, box);
  }
  // Text and tables or charts, one under another.
  let y = box.y;
  for (let i = 0; i < rest.length; i += 1) {
    const block = rest[i]!, room = box.y + box.h - y;
    if (block.t === "table") {
      if (room < 130 && i) return rest.slice(i);
      const { used, rest: more } = drawTable(sheet, block, { ...box, y, h: room });
      y += used + 18;
      if (more) return [more, ...rest.slice(i + 1)];
    } else if (block.t === "chart") {
      const need = Math.min(box.h, block.bars.length * 30 + (block.title ? 32 : 0));
      if (room < need && i) return rest.slice(i);
      const made = drawBars(block, { ...box, y, h: room - (rest.length > i + 1 ? Math.min(70, room * 0.2) : 0) }, theme);
      sheet.shapes.push(...made.shapes);
      y += made.used + 14;
    } else {
      const next = rest.findIndex((item, n) => n > i && !isText(item)), group = rest.slice(i, next < 0 ? undefined : next);
      const spare = next < 0 ? room : room * 0.42;
      const list = sized((size) => paras(group, size, theme), { w: box.w, h: spare }, 19, 14);
      if (!list) { if (i) return rest.slice(i); const left = drawText(sheet, group, { ...box, y, h: room }); return [...left, ...rest.slice(i + group.length)]; }
      sheet.text({ ...box, y, h: heightOf(list, box.w) + 2 }, list);
      y += heightOf(list, box.w) + 18;
      i += group.length - 1;
    }
  }
  return [];
}

export function scenes(deck: Deck): Scene[] {
  const { theme } = deck, out: Scene[] = [];
  const cover = new Sheet(deck);
  const first = deck.slides[0];
  // The picture of an untitled opening slide belongs to the cover.
  const opening = first && !first.title.length ? first : null;
  const art = opening?.body.flatMap((block) => (block.t === "image" ? [deck.pictures.get(block.src)] : [])).find(Boolean);
  const words = opening?.body.filter((block) => block.t === "text").slice(0, 1) ?? [];
  const used = opening && opening.body.every((block) => block.t === "image" || block.t === "text") && opening.body.length <= 2;
  const size = art && used ? fit(art, W * 0.42, H - 112) : null;
  const room = size ? W - X * 2 - size.w - 40 : WIDE * 0.86;
  if (size && art) cover.shapes.push({ t: "image", x: W - X - size.w, y: (H - size.h) / 2, ...size, picture: art, alt: deck.title });
  const title = sized((n) => [{ runs: [{ text: deck.title, b: true }], size: n, color: theme.onDeep, lead: 1.14 }], { w: room, h: 230 }, 54, 24) ?? [{ runs: [{ text: deck.title, b: true }], size: 24, color: theme.onDeep, lead: 1.14 }];
  const under: Para[] = [];
  const intro = deck.subtitle || (used && words[0]?.t === "text" ? plain(words[0].runs) : "");
  if (intro) under.push({ runs: [{ text: intro.slice(0, 260) }], size: intro.length > 120 ? 17 : 21, color: "D9E1EE", lead: 1.4 });
  const h1 = heightOf(title, room), h2 = under.length ? heightOf(under, room) + 20 : 0, top = (H - h1 - h2) / 2;
  cover.text({ x: X, y: top, w: room, h: h1 + 2 }, title, "top", "title");
  if (under.length) cover.text({ x: X, y: top + h1 + 20, w: room, h: h2 }, under);
  if (deck.author) cover.text({ x: X, y: H - 62, w: room, h: 24 }, [{ runs: [{ text: deck.author }], size: 13, color: "B8C4D8" }]);
  out.push({ bg: theme.deep, shapes: cover.shapes, title: deck.title });
  for (const slide of used ? deck.slides.slice(1) : deck.slides) {
    if (slide.section || (slide.title.length && !slide.body.length)) {
      const sheet = new Sheet(deck), note = slide.body.filter((block) => block.t === "text" || block.t === "list");
      const list = sized((n) => [{ runs: slide.title.map((run) => ({ ...run, b: true })), size: n, color: theme.onDeep, lead: 1.16 }], { w: WIDE * 0.8, h: 220 }, 46, 22) ?? [];
      const below = note.length ? sized((n) => paras(note, n, { ...theme, ink: "D9E1EE", accent: "FFFFFF" }), { w: WIDE * 0.8, h: 150 }, 20, 12) ?? [] : [];
      const h = heightOf(list, WIDE * 0.8), start = (H - h - (below.length ? heightOf(below, WIDE * 0.8) + 18 : 0)) / 2;
      sheet.text({ x: X, y: start, w: WIDE * 0.8, h: h + 2 }, list, "top", "title");
      sheet.text({ x: X, y: start + h + 18, w: WIDE * 0.8, h: 160 }, below);
      out.push({ bg: theme.deep, shapes: sheet.shapes, title: plain(slide.title) });
      const more = slide.body.filter((block) => !note.includes(block as never));
      if (!more.length) continue;
      slide.title = []; slide.body = more;
    }
    let left = slide.body, part = 0;
    while ((left.length || !part) && part < 8) {
      const sheet = new Sheet(deck);
      let y = 44;
      if (slide.title.length) {
        const heading = sized((n) => [{ runs: slide.title.map((run) => ({ ...run, b: true })), size: n, color: theme.ink, lead: 1.2 }], { w: WIDE, h: 78 }, 32, 18) ?? [{ runs: slide.title, size: 18, color: theme.ink, lead: 1.2 }];
        const h = heightOf(heading, WIDE);
        sheet.text({ x: X, y, w: WIDE, h: h + 2 }, heading, "top", "title");
        y += h + 26;
      }
      const next = drawBody(sheet, left, { x: X, y, w: WIDE, h: H - FOOT - 22 - y });
      sheet.text({ x: X, y: H - FOOT, w: WIDE * 0.8, h: 16 }, [{ runs: [{ text: deck.title.length > 80 ? `${deck.title.slice(0, 79)}…` : deck.title }], size: 10, color: theme.muted }]);
      sheet.text({ x: W - X - 60, y: H - FOOT, w: 60, h: 16 }, [{ runs: [{ text: String(out.length + 1) }], size: 10, color: theme.muted, align: "r" }], "top", "page");
      out.push({ bg: theme.paper, shapes: sheet.shapes, title: plain(slide.title) || deck.title });
      part += 1;
      if (next.length && JSON.stringify(next).length >= JSON.stringify(left).length) break;
      left = next;
    }
  }
  return out;
}
