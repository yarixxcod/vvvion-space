import { inflate } from "./bytes.ts";
import { bold, mono, regular } from "./font-data.ts";

export type Face = "regular" | "bold" | "mono";
export type Font = { data: Uint8Array; upm: number; ascent: number; descent: number; box: number[]; glyphs: Map<number, number>; widths: number[] };

const loaded = new Map<Face, Font>();

export function font(face: Face): Font {
  const ready = loaded.get(face);
  if (ready) return ready;
  const data = inflate.base64({ regular, bold, mono }[face]);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < view.getUint16(4); i += 1) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...data.subarray(at, at + 4)), view.getUint32(at + 8));
  }
  const at = (name: string) => tables.get(name)!;
  const head = at("head"), hhea = at("hhea"), hmtx = at("hmtx"), cmap = at("cmap");
  const metrics = view.getUint16(hhea + 34), count = view.getUint16(at("maxp") + 4);
  const widths = Array.from({ length: count }, (_, i) => view.getUint16(hmtx + Math.min(i, metrics - 1) * 4));
  const glyphs = new Map<number, number>();
  for (let i = 0; i < view.getUint16(cmap + 2); i += 1) {
    const sub = cmap + view.getUint32(cmap + 4 + i * 8 + 4);
    if (view.getUint16(sub) !== 4) continue;
    const segments = view.getUint16(sub + 6) / 2;
    for (let s = 0; s < segments; s += 1) {
      const end = view.getUint16(sub + 14 + s * 2), start = view.getUint16(sub + 16 + segments * 2 + s * 2);
      const delta = view.getUint16(sub + 16 + segments * 4 + s * 2), slot = sub + 16 + segments * 6 + s * 2, offset = view.getUint16(slot);
      for (let code = start; code <= end && code < 0xffff; code += 1) {
        const glyph = offset ? view.getUint16(slot + offset + (code - start) * 2) : code;
        if (glyph || !offset) { const id = (glyph + delta) & 0xffff; if (id) glyphs.set(code, id); }
      }
    }
    break;
  }
  const made: Font = { data, upm: view.getUint16(head + 18), ascent: view.getInt16(hhea + 4), descent: view.getInt16(hhea + 6), box: [36, 38, 40, 42].map((n) => view.getInt16(head + n)), glyphs, widths };
  loaded.set(face, made);
  return made;
}

const SWAP: Record<string, string> = { "\u00ad": "", "\u2011": "-", "\u2009": " ", "\u200a": " ", "\u202f": " ", "\u2007": " ", "\u2060": "", "\u200b": "", "\ufeff": "", "☐": "□", "□": "○", "✔": "✓", "✅": "✓", "☑": "✓", "✖": "✗", "❌": "✗", "⭐": "★", "➡": "→", "➜": "→", "➔": "→", "▪": "■", "◆": "■", "‑": "-", "−": "–" };
/** Only what the font can draw: an emoji would otherwise print as an empty box. */
export function drawable(text: string, face: Face): string {
  const { glyphs } = font(face);
  let out = "";
  for (let char of text) {
    for (let i = 0; i < 2 && !glyphs.has(char.codePointAt(0) ?? 0) && SWAP[char] !== undefined; i += 1) char = SWAP[char]!;
    if (!char || char === "\n") { out += char; continue; }
    if (glyphs.has(char.codePointAt(0)!)) out += char;
  }
  return out === text ? text : out.replace(/ {2,}/g, " ");
}

export function widthOf(text: string, face: Face, size: number): number {
  const { glyphs, widths, upm } = font(face);
  let sum = 0;
  for (const char of text) sum += widths[glyphs.get(char.codePointAt(0)!) ?? 0]!;
  return (sum * size) / upm;
}

/** The share of letters the built-in font has no glyphs for, for example Chinese or Arabic. */
export function missingShare(text: string): number {
  const letters = [...text].filter((char) => /\p{L}/u.test(char));
  return letters.length ? letters.filter((char) => !font("regular").glyphs.has(char.codePointAt(0)!)).length / letters.length : 0;
}
