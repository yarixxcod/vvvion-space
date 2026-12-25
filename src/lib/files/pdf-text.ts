import { inflateSync, unzlibSync } from "fflate";

/** Text of a PDF without a renderer: enough for documents with a text layer. Runs in the browser and on the server. */
export type PdfText = { text: string; pages: number; problem?: "scan" | "locked" | "broken" };
type Value = number | string | boolean | null | Name | Ref | Value[] | Dict | Bytes;
type Dict = Map<string, Value>;
class Name { readonly v: string; constructor(v: string) { this.v = v; } }
class Ref { readonly n: number; constructor(n: number) { this.n = n; } }
class Bytes { readonly v: string; constructor(v: string) { this.v = v; } }
class Op { readonly v: string; constructor(v: string) { this.v = v; } }
type Font = { wide: boolean; map: Map<number, string> | null; widths: Map<number, number>; fallback: number; table: string[] | null };

const MAX_STREAM = 16_000_000;
const SPACE = "\0\t\n\f\r ", STOP = SPACE + "()<>[]{}/%";

class Reader {
  at: number;
  readonly s: string;
  constructor(s: string, at = 0) { this.s = s; this.at = at; }
  skip() {
    for (; this.at < this.s.length; this.at += 1) {
      const c = this.s[this.at]!;
      if (c === "%") { while (this.at < this.s.length && this.s[this.at] !== "\n" && this.s[this.at] !== "\r") this.at += 1; }
      else if (!SPACE.includes(c)) return;
    }
  }
  /** The next value or operator; undefined at the end. */
  next(depth = 0): Value | Op | undefined {
    this.skip();
    const s = this.s, c = s[this.at];
    if (c === undefined || depth > 40) { this.at = depth > 40 ? s.length : this.at; return undefined; }
    if (c === "/") {
      const from = ++this.at;
      while (this.at < s.length && !STOP.includes(s[this.at]!)) this.at += 1;
      return new Name(s.slice(from, this.at).replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));
    }
    if (c === "(") return this.literal();
    if (c === "<" && s[this.at + 1] === "<") {
      this.at += 2;
      const dict: Dict = new Map();
      for (;;) {
        this.skip();
        if (s.startsWith(">>", this.at)) { this.at += 2; return dict; }
        const key = this.next(depth + 1);
        if (key === undefined) return dict;
        if (!(key instanceof Name)) continue;
        this.skip();
        if (s.startsWith(">>", this.at)) { this.at += 2; return dict; }
        const value = this.value(depth + 1);
        if (value !== undefined && !(value instanceof Op)) dict.set(key.v, value);
      }
    }
    if (c === "<") {
      const end = s.indexOf(">", this.at), hex = s.slice(this.at + 1, end < 0 ? s.length : end).replace(/[^0-9a-f]/gi, "");
      this.at = end < 0 ? s.length : end + 1;
      let out = "";
      for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2).padEnd(2, "0"), 16));
      return new Bytes(out);
    }
    if (c === "[") {
      this.at += 1;
      const list: Value[] = [];
      for (;;) {
        this.skip();
        if (s[this.at] === "]" || this.at >= s.length) { this.at += 1; return list; }
        const value = this.value(depth + 1);
        if (value === undefined) return list;
        if (!(value instanceof Op)) list.push(value);
      }
    }
    if (STOP.includes(c)) { this.at += 1; return new Op(c); }
    const from = this.at;
    while (this.at < s.length && !STOP.includes(s[this.at]!)) this.at += 1;
    const word = s.slice(from, this.at);
    if (/^[+-]*\d*\.?\d*(?:-\d*)?$/.test(word) && /\d/.test(word)) return Number.parseFloat(word) || 0;
    return word === "true" ? true : word === "false" ? false : word === "null" ? null : new Op(word);
  }
  value(depth = 0): Value | Op | undefined {
    const first = this.next(depth);
    if (typeof first !== "number" || !Number.isInteger(first) || first < 0) return first;
    const ref = /^[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![A-Za-z])/.exec(this.s.slice(this.at, this.at + 24));
    if (!ref) return first;
    this.at += ref[0].length;
    return new Ref(first);
  }
  literal(): Bytes {
    const s = this.s;
    const out: string[] = [];
    let open = 1;
    for (this.at += 1; this.at < s.length; this.at += 1) {
      const c = s[this.at]!;
      if (c === "\\") {
        const code = /^[0-7]{1,3}/.exec(s.slice(this.at + 1, this.at + 4));
        if (code) { out.push(String.fromCharCode(parseInt(code[0], 8) & 255)); this.at += code[0].length; continue; }
        this.at += 1;
        const e = s[this.at]!;
        if (e === "\r") { if (s[this.at + 1] === "\n") this.at += 1; }
        else if (e !== "\n" && e !== undefined) out.push(({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" } as Record<string, string>)[e] ?? e);
        continue;
      }
      if (c === "(") open += 1;
      if (c === ")" && (open -= 1) === 0) { this.at += 1; break; }
      out.push(c);
    }
    return new Bytes(out.join(""));
  }
}

const latin = (bytes: Uint8Array) => { const parts: string[] = []; for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192))); return parts.join(""); };

const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const CP1251 = "ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ\u00a0ЎўЈ¤Ґ¦§Ё©Є«¬\u00ad®Ї°±Ііґµ¶·ё№є»јЅѕїАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюя";
const NAMES: Record<string, string> = { space: " ", period: ".", comma: ",", hyphen: "-", colon: ":", semicolon: ";", parenleft: "(", parenright: ")", slash: "/", percent: "%", exclam: "!", question: "?", quotedbl: '"', quotesingle: "'", ampersand: "&", plus: "+", equal: "=", underscore: "_", at: "@", numbersign: "#", dollar: "$", asterisk: "*", bullet: "•", endash: "–", emdash: "—", quoteleft: "‘", quoteright: "’", quotedblleft: "“", quotedblright: "”", guillemotleft: "«", guillemotright: "»", ellipsis: "…", fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", ffl: "ffl", zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", degree: "°", minus: "−", bracketleft: "[", bracketright: "]", less: "<", greater: ">", bar: "|", backslash: "\\", afii61352: "№", afii10023: "Ё", afii10071: "ё" };
function glyphName(name: string): string {
  if (NAMES[name]) return NAMES[name]!;
  if (/^[A-Za-z]$/.test(name)) return name;
  const uni = /^uni([0-9A-F]{4})/i.exec(name) ?? /^u([0-9A-F]{4,6})$/i.exec(name);
  if (uni) return String.fromCodePoint(Math.min(0x10ffff, parseInt(uni[1]!, 16)));
  // The old names of Russian letters.
  const old = Number(/^afii(\d{5})$/.exec(name)?.[1]);
  if (old >= 10017 && old <= 10049) { const n = old - 10017; return String.fromCharCode(0x410 + (n > 6 ? n - 1 : n)); }
  if (old >= 10065 && old <= 10097) { const n = old - 10065; return String.fromCharCode(0x430 + (n > 6 ? n - 1 : n)); }
  return "";
}

class Pdf {
  private raw: string;
  private bytes: Uint8Array;
  private where = new Map<number, number>();
  private packed = new Map<number, [stream: number, index: number]>();
  private ready = new Map<number, Value>();
  private opened = new Map<number, { text: string; offsets: Map<number, number> }>();
  private budget = 60_000_000;
  locked = false;
  root: Value = null;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.raw = latin(bytes);
    // Objects are found by looking, so a damaged cross-reference table does not matter. A later copy wins.
    for (const match of this.raw.matchAll(/(?:^|[^\d])(\d{1,8})[ \t\r\n]+\d{1,5}[ \t\r\n]+obj(?![a-z])/g)) this.where.set(Number(match[1]), match.index + match[0].length);
    for (const match of this.raw.matchAll(/trailer/g)) { const dict = new Reader(this.raw, match.index + 7).next(); if (dict instanceof Map) this.trailer(dict); }
    for (const id of [...this.where.keys()]) {
      const at = this.where.get(id)!, head = this.raw.slice(at, at + 400);
      if (!/\/(?:ObjStm|XRef)\b/.test(head)) continue;
      const dict = this.get(new Ref(id));
      if (!(dict instanceof Map)) continue;
      if (this.name(dict, "Type") === "XRef") this.trailer(dict);
      else if (this.name(dict, "Type") === "ObjStm") {
        const body = this.stream(id);
        const reader = new Reader(body), offsets = new Map<number, number>(), first = this.num(dict, "First");
        for (let i = 0; i < Math.min(20_000, this.num(dict, "N")); i += 1) { const n = reader.next(), offset = reader.next(); if (typeof n === "number" && typeof offset === "number") { offsets.set(n, first + offset); if (!this.where.has(n)) this.packed.set(n, [id, i]); } }
        this.opened.set(id, { text: body, offsets });
      }
    }
  }
  private trailer(dict: Dict) { if (dict.has("Encrypt")) this.locked = true; if (dict.has("Root")) this.root = dict.get("Root")!; }
  get(value: Value | undefined): Value {
    for (let i = 0; value instanceof Ref && i < 8; i += 1) value = this.load(value.n);
    return value ?? null;
  }
  private load(id: number): Value {
    if (this.ready.has(id)) return this.ready.get(id)!;
    this.ready.set(id, null);
    let value: Value | Op | undefined = null;
    const at = this.where.get(id), inside = this.packed.get(id);
    if (at !== undefined) value = new Reader(this.raw, at).value();
    else if (inside) { const box = this.opened.get(inside[0]); if (box) value = new Reader(box.text, box.offsets.get(id)).value(); }
    const clean = value === undefined || value instanceof Op ? null : value;
    this.ready.set(id, clean);
    return clean;
  }
  dict(from: Dict, key: string): Dict | null { const value = this.get(from.get(key)); return value instanceof Map ? value : null; }
  num(from: Dict, key: string): number { const value = this.get(from.get(key)); return typeof value === "number" ? value : 0; }
  name(from: Dict, key: string): string { const value = this.get(from.get(key)); return value instanceof Name ? value.v : ""; }
  stream(id: number): string {
    const at = this.where.get(id), dict = this.get(new Ref(id));
    if (at === undefined || !(dict instanceof Map)) return "";
    const found = this.raw.indexOf("stream", at);
    if (found < 0) return "";
    let start = found + 6;
    if (this.raw[start] === "\r") start += 1;
    if (this.raw[start] === "\n") start += 1;
    let size = this.num(dict, "Length");
    if (!size || !/^\s*endstream/.test(this.raw.slice(start + size, start + size + 14))) { const end = this.raw.indexOf("endstream", start); size = (end < 0 ? this.raw.length : end) - start; }
    let data: Uint8Array = this.bytes.subarray(start, start + size);
    const filter = this.get(dict.get("Filter")), parms = this.get(dict.get("DecodeParms") ?? null);
    const filters = (Array.isArray(filter) ? filter : filter ? [filter] : []).map((item) => this.get(item));
    for (const [i, item] of filters.entries()) {
      const kind = item instanceof Name ? item.v : "";
      if (kind === "FlateDecode" || kind === "Fl") {
        if (this.budget <= 0) return "";
        const out = new Uint8Array(Math.min(MAX_STREAM, Math.max(65_536, data.length * 24)));
        try { data = unzlibSync(data, { out }); } catch { try { data = inflateSync(data.subarray(2), { out }); } catch { return ""; } }
        this.budget -= data.length;
        const parm = Array.isArray(parms) ? this.get(parms[i]) : parms;
        if (parm instanceof Map && this.num(parm, "Predictor") > 9) data = unpredict(data, this.num(parm, "Columns") || 1, (this.num(parm, "Colors") || 1) * (this.num(parm, "BitsPerComponent") || 8));
      } else if (kind === "ASCIIHexDecode" || kind === "AHx") {
        const hex = latin(data).split(">")[0]!.replace(/[^0-9a-f]/gi, "");
        data = Uint8Array.from({ length: hex.length >> 1 }, (_, n) => parseInt(hex.slice(n * 2, n * 2 + 2), 16));
      } else if (kind === "ASCII85Decode" || kind === "A85") data = ascii85(latin(data));
      else return "";
    }
    return latin(data);
  }
  pages(): Dict[] {
    const out: Dict[] = [], seen = new Set<Value>();
    const walk = (value: Value | undefined, inherited: Value | undefined, depth: number) => {
      const node = this.get(value);
      if (!(node instanceof Map) || seen.has(node) || depth > 30 || out.length >= 1_000) return;
      seen.add(node);
      const resources = node.get("Resources") ?? inherited, kids = this.get(node.get("Kids"));
      if (Array.isArray(kids)) { for (const kid of kids) walk(kid, resources, depth + 1); return; }
      if (resources !== undefined) node.set("Resources", resources);
      out.push(node);
    };
    const root = this.get(this.root);
    if (root instanceof Map) walk(root.get("Pages"), undefined, 0);
    if (!out.length) for (const id of [...this.where.keys(), ...this.packed.keys()]) { const node = this.get(new Ref(id)); if (node instanceof Map && this.name(node, "Type") === "Page") out.push(node); }
    return out;
  }
  private fonts = new Map<Dict, Font>();
  font(dict: Dict): Font {
    const ready = this.fonts.get(dict);
    if (ready) return ready;
    const wide = this.name(dict, "Subtype") === "Type0", unicode = dict.get("ToUnicode");
    const map = unicode instanceof Ref ? cmap(this.stream(unicode.n)) : null;
    const widths = new Map<number, number>();
    let fallback = 500, table: string[] | null = null;
    if (wide) {
      const child = this.get((this.get(dict.get("DescendantFonts")) as Value[] | null)?.[0]);
      if (child instanceof Map) {
        fallback = this.num(child, "DW") || 1000;
        const list = this.get(child.get("W"));
        if (Array.isArray(list)) for (let i = 0; i < list.length;) {
          const from = this.get(list[i]), then = this.get(list[i + 1]);
          if (typeof from !== "number") break;
          if (Array.isArray(then)) { then.forEach((w, n) => { const value = this.get(w); if (typeof value === "number") widths.set(from + n, value); }); i += 2; }
          else { const w = this.get(list[i + 2]); if (typeof then === "number" && typeof w === "number") for (let n = from; n <= Math.min(then, from + 65_535); n += 1) widths.set(n, w); i += 3; }
        }
      }
    } else {
      const first = this.num(dict, "FirstChar"), list = this.get(dict.get("Widths"));
      if (Array.isArray(list)) list.forEach((w, n) => { const value = this.get(w); if (typeof value === "number") widths.set(first + n, value); });
      const encoding = this.get(dict.get("Encoding")), base = this.name(dict, "BaseFont");
      const russian = /cyr|1251/i.test(base) || (encoding instanceof Name && /1251|cyr/i.test(encoding.v));
      table = Array.from({ length: 256 }, (_, n) => (n < 128 ? String.fromCharCode(n) : russian ? CP1251[n - 128]! : n < 160 ? CP1252[n - 128]! : String.fromCharCode(n)));
      if (encoding instanceof Map) {
        const changes = this.get(encoding.get("Differences"));
        let code = 0;
        if (Array.isArray(changes)) for (const item of changes) { const value = this.get(item); if (typeof value === "number") code = value; else if (value instanceof Name) { table[code & 255] = glyphName(value.v); code += 1; } }
      }
    }
    const font: Font = { wide, map: map?.size ? map : null, widths, fallback, table };
    this.fonts.set(dict, font);
    return font;
  }
}

function unpredict(data: Uint8Array, columns: number, bits: number): Uint8Array {
  const unit = Math.max(1, bits >> 3), row = Math.ceil((columns * bits) / 8), rows = Math.floor(data.length / (row + 1)), out = new Uint8Array(rows * row);
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < row; x += 1) {
    const kind = data[y * (row + 1)], at = y * row + x, a = x >= unit ? out[at - unit]! : 0, b = y ? out[at - row]! : 0, c = y && x >= unit ? out[at - row - unit]! : 0;
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    out[at] = data[y * (row + 1) + 1 + x]! + (kind === 1 ? a : kind === 2 ? b : kind === 3 ? (a + b) >> 1 : kind === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
  }
  return out;
}

function ascii85(text: string): Uint8Array {
  const out: number[] = [];
  let group: number[] = [];
  const flush = (size: number) => { let n = 0; for (let i = 0; i < 5; i += 1) n = n * 85 + (group[i] ?? 84); for (let i = 0; i < size; i += 1) out.push(Math.floor(n / 256 ** (3 - i)) & 255); group = []; };
  for (const c of text) {
    if (c === "~") break;
    if (c === "z" && !group.length) { out.push(0, 0, 0, 0); continue; }
    const n = c.charCodeAt(0) - 33;
    if (n < 0 || n > 84) continue;
    group.push(n);
    if (group.length === 5) flush(4);
  }
  if (group.length > 1) flush(group.length - 1);
  return new Uint8Array(out);
}

function cmap(source: string): Map<number, string> {
  const map = new Map<number, string>();
  const text = (hex: string) => { let out = ""; const clean = hex.replace(/\s/g, ""); for (let i = 0; i + 3 < clean.length; i += 4) out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16)); return out || String.fromCharCode(parseInt(clean, 16) || 0); };
  for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const pair of block[1]!.matchAll(/<([0-9a-f\s]+)>\s*<([0-9a-f\s]*)>/gi)) if (pair[2]!.trim()) map.set(parseInt(pair[1]!.replace(/\s/g, ""), 16), text(pair[2]!));
  for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const row of block[1]!.matchAll(/<([0-9a-f\s]+)>\s*<([0-9a-f\s]+)>\s*(?:<([0-9a-f\s]+)>|\[([^\]]*)\])/gi)) {
    const from = parseInt(row[1]!.replace(/\s/g, ""), 16), to = Math.min(parseInt(row[2]!.replace(/\s/g, ""), 16), from + 65_535);
    if (row[4] !== undefined) [...row[4].matchAll(/<([0-9a-f\s]+)>/gi)].forEach((item, i) => map.set(from + i, text(item[1]!)));
    else { const start = text(row[3]!), head = start.slice(0, -1), last = start.charCodeAt(start.length - 1); for (let code = from; code <= to; code += 1) map.set(code, head + String.fromCharCode(last + code - from)); }
  }
  return map;
}

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
type Piece = { x: number; y: number; end: number; size: number; text: string };

function pageText(pdf: Pdf, page: Dict): string {
  const pieces: Piece[] = [];
  let work = 0;
  const run = (source: string, resources: Dict | null, base: Matrix, depth: number) => {
    const reader = new Reader(source), fonts = resources && pdf.dict(resources, "Font");
    let args: Value[] = [], ctm = base, tm: Matrix = [1, 0, 0, 1, 0, 0], line = tm;
    let state = { font: null as Font | null, size: 1, char: 0, word: 0, scale: 1, lead: 0, rise: 0 };
    const stack: { ctm: Matrix; state: typeof state }[] = [];
    const n = (i: number) => (typeof args[i] === "number" ? (args[i] as number) : 0);
    const matrix = (): Matrix => [n(0), n(1), n(2), n(3), n(4), n(5)];
    const move = (x: number, y: number) => { line = times([1, 0, 0, 1, x, y], line); tm = line; };
    const show = (value: string) => {
      const font = state.font;
      if (!font) return;
      let text = "", advance = 0;
      for (let i = 0; i < value.length; i += font.wide ? 2 : 1) {
        const code = font.wide ? (value.charCodeAt(i) << 8) | (value.charCodeAt(i + 1) || 0) : value.charCodeAt(i);
        text += font.map?.get(code) ?? font.table?.[code] ?? "";
        advance += ((font.widths.get(code) ?? font.fallback) / 1000) * state.size + state.char + (code === 32 && !font.wide ? state.word : 0);
      }
      const at = times(tm, ctm), size = Math.abs(state.size) * (Math.hypot(at[2], at[3]) || 1);
      tm = times([1, 0, 0, 1, advance * state.scale, 0], tm);
      const end = times(tm, ctm);
      if (text) pieces.push({ x: at[4], y: at[5], end: end[4], size, text });
    };
    for (let token = reader.next(); token !== undefined; token = reader.next()) {
      if ((work += 1) > 1_500_000) return;
      if (!(token instanceof Op)) { args.push(token); if (args.length > 64) args = args.slice(-32); continue; }
      switch (token.v) {
        case "q": if (stack.length < 200) stack.push({ ctm, state: { ...state } }); break;
        case "Q": { const last = stack.pop(); if (last) ({ ctm, state } = last); break; }
        case "cm": ctm = times(matrix(), ctm); break;
        case "BT": tm = line = [1, 0, 0, 1, 0, 0]; break;
        case "Tf": { const found = args[0] instanceof Name && fonts ? pdf.dict(fonts, args[0].v) : null; state.font = found ? pdf.font(found) : null; state.size = n(1); break; }
        case "Tc": state.char = n(0); break;
        case "Tw": state.word = n(0); break;
        case "Tz": state.scale = n(0) / 100 || 1; break;
        case "TL": state.lead = n(0); break;
        case "Td": move(n(0), n(1)); break;
        case "TD": state.lead = -n(1); move(n(0), n(1)); break;
        case "Tm": tm = line = matrix(); break;
        case "T*": move(0, -state.lead); break;
        case "Tj": if (args[0] instanceof Bytes) show(args[0].v); break;
        case "'": move(0, -state.lead); if (args[0] instanceof Bytes) show(args[0].v); break;
        case '"': state.word = n(0); state.char = n(1); move(0, -state.lead); if (args[2] instanceof Bytes) show(args[2].v); break;
        case "TJ": if (Array.isArray(args[0])) for (const item of args[0]) { if (item instanceof Bytes) show(item.v); else if (typeof item === "number") tm = times([1, 0, 0, 1, (-item / 1000) * state.size * state.scale, 0], tm); } break;
        case "Do": {
          const forms = resources && pdf.dict(resources, "XObject"), target = args[0] instanceof Name ? forms?.get(args[0].v) : undefined, form = pdf.get(target);
          if (target instanceof Ref && form instanceof Map && depth < 6 && pdf.name(form, "Subtype") === "Form") {
            const own = pdf.get(form.get("Matrix")), m = Array.isArray(own) && own.length === 6 && own.every((item) => typeof item === "number") ? (own as Matrix) : ([1, 0, 0, 1, 0, 0] as Matrix);
            run(pdf.stream(target.n), pdf.dict(form, "Resources") ?? resources, times(m, ctm), depth + 1);
          }
          break;
        }
        case "ID": { const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g; end.lastIndex = reader.at; const found = end.exec(source); reader.at = found ? end.lastIndex : source.length; break; }
      }
      args = [];
    }
  };
  const contents = page.get("Contents"), direct = pdf.get(contents);
  const parts = Array.isArray(direct) ? direct : contents instanceof Ref ? [contents] : [];
  run(parts.map((part) => (part instanceof Ref ? pdf.stream(part.n) : "")).join("\n"), pdf.dict(page, "Resources"), [1, 0, 0, 1, 0, 0], 0);
  // Pieces on one height make a line; a wide gap inside it is a table column.
  const rows: { y: number; size: number; list: Piece[] }[] = [];
  for (const piece of pieces) {
    let row = rows.at(-1);
    if (!row || Math.abs(row.y - piece.y) > Math.max(1.5, Math.min(row.size, piece.size) * 0.4)) row = rows.slice(-60).find((item) => Math.abs(item.y - piece.y) <= Math.min(item.size, piece.size) * 0.2 && piece.x > Math.max(...item.list.map((other) => other.end)) - 1);
    if (!row) rows.push(row = { y: piece.y, size: piece.size, list: [] });
    row.list.push(piece);
  }
  let out = "", previous: (typeof rows)[number] | null = null;
  for (const row of rows) {
    row.list.sort((a, b) => a.x - b.x);
    let text = "", end = row.list[0]!.x;
    for (const piece of row.list) {
      const gap = piece.x - end;
      if (text && gap > piece.size * 1.6 && !/^\s*$/.test(piece.text)) text = `${text.trimEnd()} | `;
      else if (text && gap > piece.size * 0.16 && !/\s$/.test(text) && !/^\s/.test(piece.text)) text += " ";
      text += piece.text;
      end = Math.max(end, piece.end);
    }
    text = text.replace(/[ \t\u00a0]+/g, " ").trim();
    if (!text) continue;
    if (previous) out += Math.abs(previous.y - row.y) > Math.max(previous.size, row.size) * 1.9 || previous.size / row.size > 1.25 || row.size / previous.size > 1.25 ? "\n\n" : "\n";
    out += text;
    previous = row;
  }
  return out;
}

export function readPdf(bytes: Uint8Array, limit = 400_000): PdfText {
  try {
    const pdf = new Pdf(bytes);
    const pages = pdf.pages();
    if (pdf.locked) return { text: "", pages: pages.length, problem: "locked" };
    if (!pages.length) return { text: "", pages: 0, problem: "broken" };
    let text = "";
    const until = Date.now() + 2_500;
    for (const [i, page] of pages.entries()) {
      const part = pageText(pdf, page);
      if (part) text += `${text ? "\n\n" : ""}[Страница ${i + 1}]\n${part}`;
      if (text.length > limit || Date.now() > until) { text = `${text.slice(0, limit)}\n\n[Дальше документ не прочитан: всего страниц ${pages.length}]`; break; }
    }
    // eslint-disable-next-line no-control-regex -- Broken fonts give control bytes instead of letters.
    const readable = text.replace(/\[Страница \d+\]/g, "").replace(/[\s\u0000-\u001f\ufffd]/g, "");
    return readable.length < Math.min(20, pages.length * 4) ? { text: "", pages: pages.length, problem: "scan" } : { text, pages: pages.length };
  } catch {
    return { text: "", pages: 0, problem: "broken" };
  }
}
