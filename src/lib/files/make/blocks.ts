/** The Markdown a model writes, as the few blocks every document format can draw. */
export type Run = { text: string; b?: boolean; i?: boolean; code?: boolean; link?: string };
export type Item = { runs: Run[]; level: number; mark: string };
export type Bar = { label: string; value: number; text: string };
export type Block =
  | { t: "heading"; level: number; runs: Run[] }
  | { t: "text"; runs: Run[] }
  | { t: "list"; ordered: boolean; items: Item[] }
  | { t: "quote"; runs: Run[] }
  | { t: "code"; text: string }
  | { t: "table"; head: Run[][]; rows: Run[][][]; align: ("l" | "r" | "c")[] }
  | { t: "image"; src: string; alt: string }
  | { t: "chart"; title: string; bars: Bar[] }
  | { t: "break" };

const MARKS = /\*\*\*([^*]+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|(?<![\p{L}\p{N}*])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![\p{L}\p{N}])|(?<![\p{L}\p{N}_])_([^_\s](?:[^_]*?[^_\s])?)_(?![\p{L}\p{N}_])|`([^`]+)`|~~(.+?)~~|\[([^\]]+)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)|(https?:\/\/[^\s<>)\]]+)/gu;

const PICTURE = /!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?[^)]*\)/g;

export function inline(source: string, style: Omit<Run, "text"> = {}): Run[] {
  const text = source.replace(PICTURE, "$1").replace(/<br\s*\/?>/gi, "\n").replace(/<\/?(?:b|i|u|em|strong|span|p|div|center|sup|sub|small)(?:\s[^>]*)?>/gi, "");
  const out: Run[] = [];
  const put = (value: string, extra: Omit<Run, "text"> = {}) => { if (value) out.push({ text: value.replace(/\\([\\*_`[\]()#~|>-])/g, "$1"), ...style, ...extra }); };
  let at = 0;
  for (const match of text.matchAll(MARKS)) {
    if (match.index > 0 && text[match.index - 1] === "\\") continue;
    put(text.slice(at, match.index));
    at = match.index + match[0].length;
    if (match[1]) out.push(...inline(match[1], { ...style, b: true, i: true }));
    else if (match[2] ?? match[3]) out.push(...inline((match[2] ?? match[3])!, { ...style, b: true }));
    else if (match[4] ?? match[5]) out.push(...inline((match[4] ?? match[5])!, { ...style, i: true }));
    else if (match[6]) out.push({ text: match[6], ...style, code: true });
    else if (match[7]) out.push(...inline(match[7], style));
    else if (match[8]) out.push(...inline(match[8], { ...style, ...(/^https?:\/\//i.test(match[9]!) ? { link: match[9] } : {}) }));
    else if (match[10]) {
      const url = match[10].replace(/[.,;:!?]+$/, "");
      out.push({ text: url, ...style, link: url });
      at = match.index + url.length;
    }
  }
  put(text.slice(at));
  return out;
}

export const plain = (runs: Run[]) => runs.map((run) => run.text).join("");
/** Cut runs from a character position on. */
export function after(runs: Run[], from: number): Run[] {
  let left = from;
  return runs.flatMap((run) => {
    if (left >= run.text.length) { left -= run.text.length; return []; }
    const text = run.text.slice(left);
    left = 0;
    return [{ ...run, text }];
  });
}

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
const RULE = /^\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const LIST = /^(\s*)(?:([-*+•–])|(\d{1,3})[.)])\s+(.*)$/;
const IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;

/** «Алматы: 45 %» → a bar. */
function bars(text: string): { title: string; bars: Bar[] } {
  let title = "";
  const list: Bar[] = [];
  for (const line of text.split("\n")) {
    const match = /^\s*(?:[-*•]\s*)?(.+?)\s*(?::|\||—|=)\s*([^:|=]*\d[^:|=]*)\s*$/.exec(line);
    const number = match && /-?\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?/.exec(match[2]!);
    const value = number ? Number(number[0].replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")) : NaN;
    if (match && Number.isFinite(value)) list.push({ label: match[1]!.replace(/\*\*/g, "").trim(), value, text: match[2]!.trim() });
    else if (line.trim() && !title && !list.length) title = line.replace(/^\s*(?:#+|title:|заголовок:)\s*/i, "").trim();
  }
  return { title, bars: list.slice(0, 12) };
}

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  const out: Block[] = [];
  let words: string[] = [];
  const flush = () => {
    if (words.length) out.push({ t: "text", runs: inline(words.map((line) => line.trim()).join("\n").replace(/ {2,}\n/g, "\n").replace(/([^\n])\n(?=[^\n])/g, "$1 ")) });
    words = [];
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const fence = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i += 1; i < lines.length && !lines[i]!.trim().startsWith(fence[1]!); i += 1) body.push(lines[i]!);
      const chart = /^(?:chart|bar|bars|graph|диаграмма)$/i.test(fence[2]!) ? bars(body.join("\n")) : null;
      if (chart && chart.bars.length >= 2) out.push({ t: "chart", ...chart });
      else if (body.join("").trim()) out.push({ t: "code", text: body.join("\n").replace(/\s+$/, "") });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { flush(); out.push({ t: "heading", level: heading[1]!.length, runs: inline(heading[2]!) }); continue; }
    if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); out.push({ t: "break" }); continue; }
    const image = IMAGE.exec(line);
    if (image) { flush(); out.push({ t: "image", alt: image[1]!, src: image[2]! }); continue; }
    if (line.includes("|") && RULE.test(lines[i + 1] ?? "") && lines[i + 1]!.includes("-") && cells(lines[i + 1]!).length === cells(line).length && cells(line).length > 1) {
      flush();
      const head = cells(line);
      const align = cells(lines[i + 1]!).map((cell) => (/^:.*:$/.test(cell) ? "c" : /:$/.test(cell) ? "r" : "l") as "l" | "r" | "c");
      const rows: Run[][][] = [];
      for (i += 2; i < lines.length && lines[i]!.trim() && lines[i]!.includes("|"); i += 1) {
        const row = cells(lines[i]!);
        rows.push(head.map((_, n) => inline(row[n] ?? "")));
      }
      i -= 1;
      out.push({ t: "table", head: head.map((cell) => inline(cell)), rows: rows.slice(0, 300), align });
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]!); i += 1) body.push(lines[i]!.replace(/^\s*>\s?/, ""));
      i -= 1;
      out.push({ t: "quote", runs: inline(body.join("\n").trim()) });
      continue;
    }
    if (LIST.test(line)) {
      flush();
      const items: { text: string; indent: number; mark: string }[] = [];
      for (; i < lines.length; i += 1) {
        const match = LIST.exec(lines[i]!);
        if (match) items.push({ indent: match[1]!.length, mark: match[2] ? "•" : `${match[3]}.`, text: match[4]! });
        else if (lines[i]!.trim() && /^\s{2,}/.test(lines[i]!) && items.length) items.at(-1)!.text += ` ${lines[i]!.trim()}`;
        else if (!lines[i]!.trim() && LIST.test(lines[i + 1] ?? "")) continue;
        else break;
      }
      i -= 1;
      const pictures = items.flatMap((item) => [...item.text.matchAll(PICTURE)].map((match): Block => ({ t: "image", alt: match[1]!, src: match[2]! })));
      for (const item of items) item.text = item.text.replace(PICTURE, "").trim();
      const steps = [...new Set(items.map((item) => item.indent))].sort((a, b) => a - b);
      out.push({ t: "list", ordered: items[0]!.mark !== "•", items: items.map((item) => ({ level: Math.min(2, steps.indexOf(item.indent)), mark: item.mark, runs: inline(item.text.replace(/^\[ \]\s*/, "☐ ").replace(/^\[[xх]\]\s*/i, "✓ ")) })).filter((item) => plain(item.runs).trim()) }, ...pictures);
      const list = out.at(-1 - pictures.length);
      if (list?.t === "list" && !list.items.length) out.splice(out.indexOf(list), 1);
      continue;
    }
    // A picture inside a sentence still deserves its own place.
    const inside = [...line.matchAll(PICTURE)];
    words.push(line.replace(PICTURE, "").replace(/\s{2,}$/, "\n"));
    if (inside.length) { flush(); for (const item of inside) out.push({ t: "image", alt: item[1]!, src: item[2]! }); }
  }
  flush();
  return out.filter((block) => block.t !== "text" || plain(block.runs).trim());
}

export type Slide = { title: Run[]; body: Block[]; section?: boolean };

/** Every «## » starts a slide; a later «# » is a divider between parts. */
export function toSlides(blocks: Block[], title: string): Slide[] {
  const slides: Slide[] = [];
  const same = (value: string) => value.trim().toLowerCase() === title.trim().toLowerCase();
  const major = blocks.some((block) => block.t === "heading" && block.level === 2) ? 2 : blocks.some((block) => block.t === "heading" && block.level === 1 && !same(plain(block.runs))) ? 1 : 3;
  let current: Slide | null = null;
  for (const block of blocks) {
    if (block.t === "heading" && block.level <= major) {
      current = { title: block.runs, body: [], ...(block.level === 1 && major !== 1 ? { section: true } : {}) };
      slides.push(current);
    } else if (block.t === "break") {
      current = null;
    } else {
      if (!current) slides.push(current = { title: [], body: [] });
      current.body.push(block);
    }
  }
  return slides.filter((slide) => slide.title.length || slide.body.length);
}
