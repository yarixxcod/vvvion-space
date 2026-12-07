export type MathSlot = { tex: string; display: boolean; raw: string };

const INLINE_MAX = 500;
const BLOCK_MAX = 16_000;
const TOKEN = /@@MATH(\d+)@@/g;
const MATH_DELIMITER = /\$|\\[([]/g;
const CODE_MARKER = /^[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})([^\n]*)/u;

function escaped(text: string, at: number) {
  let start = at;
  while (start > 0 && text[start - 1] === "\\") start--;
  return (at - start) % 2 !== 0;
}

function looksLikeMath(body: string) {
  const tex = body.trim();
  if (!tex || tex.length > INLINE_MAX) return false;
  if (/\\[a-zA-Z!,:;/%&#]|[\^_]|\{[.,]\}/u.test(tex)) return true;
  if (/^(?:[A-Za-z]|[\u0370-\u03ff])$/u.test(tex)) return true;
  // Bare algebra needs both an operator and a variable; amounts and prices are prose.
  // Short words such as Na, Si and CH remain valid when combined with an operator.
  return /[A-Za-z\u0370-\u03ff]/u.test(tex) &&
    /[=≠≈+×÷*/<≤>≥−-]/u.test(tex) &&
    /^(?:\s*(?:[A-Za-z\u0370-\u03ff]{1,3}|\d+(?:[.,]\d+)?|[=≠≈+×÷*/<≤>≥−-]|[()[\]])\s*)+$/u.test(tex) &&
    !/[=≠≈+×÷*/<≤>≥−-]$/u.test(tex);
}

function endOfGroup(body: string, open: number) {
  let depth = 0;
  for (let i = open; i < body.length; i++) {
    if (body[i] === "\\") { i++; continue; }
    if (body[i] === "{") depth++;
    if (body[i] === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

/** Models often write `_\text{...}` ungrouped, sometimes with an inner subscript. */
export function normalizeMathScripts(body: string) {
  const script = /([_^])\s*(\\(?:text|textrm|textnormal|mathrm|mathbf|mathit|operatorname)\s*\{)/gu;
  let output = "";
  let previous = 0;
  for (let match; (match = script.exec(body)); ) {
    if (escaped(body, match.index)) continue;
    const start = match.index + match[0].indexOf(match[2]);
    const end = endOfGroup(body, script.lastIndex - 1);
    if (end < 0) continue;
    let groupEnd = end;
    // e.g. (Z/A)_\text{CH}_2 means (Z/A)_{\text{CH}_2}, not two subscripts.
    if (body[end] === match[1]) {
      const sub = /^\s*(\{|\\[A-Za-z]+|[A-Za-z0-9])/.exec(body.slice(end + 1));
      if (sub) {
        const after = end + 1 + sub[0].length;
        const grouped = sub[1] === "{" ? endOfGroup(body, after - 1) : after;
        if (grouped > 0) groupEnd = grouped;
      }
    }
    output += `${body.slice(previous, match.index)}${match[1]}{${body.slice(start, groupEnd)}}`;
    previous = groupEnd;
    script.lastIndex = groupEnd;
  }
  return output + body.slice(previous);
}

function tidy(tex: string, display: boolean) {
  const body = normalizeMathScripts(tex.replace(/\r\n/g, "\n").trim());
  if (!display || /\\begin\s*\{/.test(body)) return body;
  let rows = body;
  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1 && !/\\\\/.test(body)) rows = lines.join(" \\\\\n");
  if (!/\\\\/.test(rows)) return body;
  return `\\begin{aligned}\n${rows}\n\\end{aligned}`;
}

function take(slots: MathSlot[], tex: string, display: boolean, raw: string) {
  const id = slots.length;
  slots.push({ tex: tidy(tex, display), display, raw });
  return `@@MATH${id}@@`;
}

function replaceOutside(source: string, slots: MathSlot[]) {
  let text = "", last = 0;
  const markers = new RegExp(MATH_DELIMITER);
  for (let match; (match = markers.exec(source)); ) {
    const start = match.index;
    if (escaped(source, start)) continue;
    const dollar = source[start] === "$";
    const display = dollar ? source[start + 1] === "$" : source[start + 1] === "[";
    const opening = dollar && !display ? 1 : 2;
    markers.lastIndex = start + opening;
    const close = dollar ? (display ? "$$" : "$") : (display ? "\\]" : "\\)");
    const bodyStart = start + opening;
    const bound = bodyStart + (display ? BLOCK_MAX : INLINE_MAX);
    // Limit candidate scanning for an unterminated delimiter in a large answer.
    const window = source.slice(bodyStart, bound + close.length);
    let offset = window.indexOf(close);
    while (offset >= 0 && escaped(source, bodyStart + offset)) offset = window.indexOf(close, offset + close.length);
    if (offset < 0) continue;
    const end = bodyStart + offset;
    const body = source.slice(bodyStart, end);
    if (!/[\p{L}\p{N}\\]/u.test(body)) continue;
    const after = source[end + close.length] ?? "";
    if (dollar && !display && (/\n/.test(body) || /[\d$]/.test(after) || !looksLikeMath(body))) continue;
    const raw = source.slice(start, end + close.length);
    const token = take(slots, body, display, raw);
    text += source.slice(last, start) + (display ? `\n\n${token}\n\n` : token);
    last = end + close.length;
    markers.lastIndex = last;
  }
  return text + source.slice(last);
}

function replaceInline(source: string, slots: MathSlot[]) {
  const matches = [...source.matchAll(/`+/gu)];
  const nextByWidth = new Map<number, number>();
  const matching = new Array<number | undefined>(matches.length);
  for (let i = matches.length - 1; i >= 0; i--) {
    const width = matches[i]![0].length;
    matching[i] = nextByWidth.get(width);
    nextByWidth.set(width, i);
  }
  let previous = 0, result = "";
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i]!.index!;
    const jump = matching[i];
    if (escaped(source, start) || jump == null) continue;
    const end = matches[jump]!.index! + matches[jump]![0].length;
    result += replaceOutside(source.slice(previous, start), slots) + source.slice(start, end);
    previous = end;
    i = jump;
  }
  return result + replaceOutside(source.slice(previous), slots);
}

/** Extract TeX before Markdown strips its delimiters. Real code spans/fences, including an open streaming fence, stay literal. */
export function prepareMath(source: string): { text: string; slots: MathSlot[] } {
  const slots: MathSlot[] = [];
  let buffer = "", text = "", fence = "", count = 0, depth = 0;
  for (const line of source.match(/[^\n]*\n|[^\n]+$/gu) ?? []) {
    const quote = /^(?: {0,3}>[ \t]?)+/u.exec(line)?.[0] ?? "";
    const quoteDepth = (quote.match(/>/gu) ?? []).length;
    if (depth > quoteDepth && line.trim()) fence = "";
    const marker = CODE_MARKER.exec(line.slice(quote.length));
    if (fence) {
      text += line;
      if (marker && marker[1]![0] === fence && marker[1]!.length >= count && !marker[2]!.trim()) fence = "";
      continue;
    }
    if (marker && !(marker[1]![0] === "`" && marker[2]!.includes("`"))) {
      text += replaceInline(buffer, slots) + line;
      buffer = "";
      fence = marker[1]![0]!;
      depth = quoteDepth;
      count = marker[1]!.length;
    } else buffer += line;
  }
  return { text: text + replaceInline(buffer, slots), slots };
}

export function mathTokenPattern() {
  return TOKEN;
}
