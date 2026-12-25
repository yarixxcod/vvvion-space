import type { Run } from "./blocks.ts";
import { drawable, font, widthOf, type Face } from "./font.ts";

export type Para = {
  runs: Run[]; size: number; color?: string; align?: "l" | "c" | "r"; lead?: number; after?: number;
  /** A bullet or number that hangs to the left of the text. */
  mark?: string; markColor?: string; indent?: number;
};
export type Seg = { text: string; face: Face; skew: boolean; x: number; w: number; link?: string };
export type Line = { segs: Seg[]; w: number };
export const MARK_GAP = 1.35;

export const leadOf = (para: Para) => para.size * (para.lead ?? 1.35);
export const indentOf = (para: Para) => (para.indent ?? 0) + (para.mark ? para.size * (para.mark.length > 2 ? 1.9 : MARK_GAP) : 0);

/** Breaks a paragraph into lines the way it will be drawn. */
export function wrap(para: Para, width: number): Line[] {
  const room = Math.max(20, width - indentOf(para));
  const lines: Line[] = [];
  let line: Line = { segs: [], w: 0 };
  const end = () => {
    const last = line.segs.at(-1);
    if (last) { const text = last.text.replace(/ +$/, ""); const w = widthOf(text, last.face, para.size); line.w -= last.w - w; last.text = text; last.w = w; }
    lines.push(line);
    line = { segs: [], w: 0 };
  };
  const put = (text: string, face: Face, run: Run) => {
    const w = widthOf(text, face, para.size), last = line.segs.at(-1);
    if (last && last.face === face && last.link === run.link && last.skew === Boolean(run.i)) { last.text += text; last.w += w; }
    else line.segs.push({ text, face, skew: Boolean(run.i), x: line.w, w, ...(run.link ? { link: run.link } : {}) });
    line.w += w;
  };
  for (const run of para.runs) {
    const face: Face = run.code ? "mono" : run.b ? "bold" : "regular";
    for (const [index, part] of drawable(run.text, face).split("\n").entries()) {
      if (index) end();
      for (const word of part.match(/ +|[^ ]+/g) ?? []) {
        if (word[0] === " ") { if (line.segs.length) put(word, face, run); continue; }
        const w = widthOf(word, face, para.size);
        if (line.w + w <= room) { put(word, face, run); continue; }
        // A short word glued to the previous run moves together with it only when that is cheap; otherwise a new line.
        if (line.segs.length) end();
        let rest = word;
        while (widthOf(rest, face, para.size) > room) {
          let n = rest.length - 1;
          while (n > 1 && widthOf(rest.slice(0, n), face, para.size) > room) n -= 1;
          put(rest.slice(0, n), face, run); end();
          rest = rest.slice(n);
        }
        put(rest, face, run);
      }
    }
  }
  if (line.segs.length || !lines.length) end();
  return lines;
}

export function heightOf(paras: Para[], width: number): number {
  return paras.reduce((sum, para, i) => sum + wrap(para, width).length * leadOf(para) + (i < paras.length - 1 ? para.after ?? 0 : 0), 0);
}
/** Where the letters stand inside a line of the given height. */
export function baseline(para: Para): number {
  const { ascent, descent, upm } = font("regular");
  const letters = ((ascent - descent) / upm) * para.size;
  return (leadOf(para) - letters) / 2 + (ascent / upm) * para.size;
}
