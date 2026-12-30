import { decodeHtml, queryTokens } from "./search-rank.ts";

/** Parts of a page that are never its text. */
const SHELL = /<(script|style|nav|form|header|footer|aside|noscript|svg|template|select|button|iframe|dialog)\b[\s\S]*?<\/\1\s*>/gi;
const SERVICE = /(?:cookie|куки|подпис(?:аться|ывайтесь)|все права защищены|all rights reserved|политик[аи] конфиденциальности|privacy policy|пользовательское соглашение|поделиться в|читайте также|войти через|включите javascript|enable javascript)/i;

/** The article itself when the page marks it, otherwise everything. */
function core(html: string): string {
  for (const tag of ["article", "main"]) {
    const found = [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`, "gi"))].map((item) => item[1] ?? "");
    const longest = found.sort((a, b) => b.length - a.length)[0];
    if (longest && decodeHtml(longest).length > 800) return longest;
  }
  return html;
}

/** The text of a page by lines: without menus, lists of links, repeated and service lines. Empty when too little is left. */
export function pageBody(html: string): string {
  const title = decodeHtml(/<title[^>]*>([\s\S]{1,400}?)<\/title>/i.exec(html)?.[1] ?? "");
  const body = core(html.replace(/<!--[\s\S]*?-->/g, " ").replace(SHELL, " "));
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of body.split(/<\/?(?:p|div|li|ul|ol|br|h[1-6]|tr|table|section|article|blockquote|dd|dt|figure)\b[^>]*>/i)) {
    const line = decodeHtml(raw);
    if (line.length < 3 || seen.has(line)) continue;
    const linked = [...raw.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].reduce((sum, item) => sum + decodeHtml(item[1] ?? "").length, 0);
    if (linked > line.length * 0.7 && line.length < 160) continue;
    if (line.length < 220 && SERVICE.test(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  const text = lines.join("\n");
  if (text.length < 200) return "";
  return title && !text.startsWith(title) ? `${title}\n${text}` : text;
}

/** A long page by the question: its beginning and the pieces that speak about it, in the order of the page. */
export function focusedText(text: string, focus: string, cap: number): string | null {
  const tokens = queryTokens(focus);
  if (!tokens.length) return null;
  const pieces: string[] = [];
  let piece = "";
  for (const line of text.split("\n")) for (let at = 0; at < line.length; at += 700) {
    const part = line.slice(at, at + 700);
    if (piece && piece.length + part.length > 700) { pieces.push(piece); piece = ""; }
    piece += (piece ? "\n" : "") + part;
  }
  if (piece) pieces.push(piece);
  const stems = tokens.map((token) => token.length > 5 ? token.slice(0, token.length - 2) : token);
  const rated = pieces.map((value, index) => {
    const low = value.toLowerCase().replace(/ё/g, "е");
    return { index, value, hits: stems.filter((stem) => low.includes(stem)).length };
  });
  if (!rated.some((item) => item.index > 0 && item.hits)) return null;
  const kept = new Set<number>([0]);
  let size = rated[0]!.value.length;
  for (const item of rated.slice(1).filter((row) => row.hits).sort((a, b) => b.hits - a.hits || a.index - b.index)) {
    if (size + item.value.length + 5 > cap) continue;
    size += item.value.length + 5;
    kept.add(item.index);
  }
  let last = -1;
  return rated.filter((item) => kept.has(item.index)).map((item) => {
    const gap = last >= 0 && item.index > last + 1 ? "\n[…]\n" : last >= 0 ? "\n" : "";
    last = item.index;
    return gap + item.value;
  }).join("");
}
