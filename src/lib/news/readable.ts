/** The article itself out of a page of a newspaper: headings, paragraphs, quotes, lists and pictures in their order. */
export type ArticleBlock = { kind: "p" | "h" | "q" | "li"; text: string } | { kind: "img"; src: string; text: string };
export type Article = { title: string; author: string; image: string; blocks: ArticleBlock[] };

type Node = { tag: string; attrs: Record<string, string>; kids: (Node | string)[]; up: Node | null; deep: number };
const VOID = new Set(["img", "br", "hr", "meta", "link", "input", "source", "wbr", "area", "base", "col", "embed", "param", "track"]);
const DROP = new Set(["script", "style", "noscript", "svg", "template", "iframe", "form", "button", "nav", "footer", "aside", "select", "textarea", "object", "canvas", "video", "audio"]);
const SELF = new Set(["p", "li", "dt", "dd", "tr", "td", "th", "option"]);
const INLINE = /^(?:a|b|strong|i|em|span|u|s|mark|small|sup|sub|time|font|abbr|q|cite|code)$/;
const BAD = /(?:^|[\s_-])(?:comment|footer|sidebar|related|recommend|promo|advert|banner|share|social|subscribe|newsletter|breadcrumb|menu|popup|cookie|tags?|widget|read-?(?:more|also)|also|teaser|copyright|paywall|author-?card|rating|poll)(?:$|[\s_-]|s\b)/i;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", bdquo: "„", shy: "", thinsp: " ", ensp: " ", emsp: " ", zwnj: "", deg: "°", euro: "€", copy: "©", reg: "®", trade: "™", times: "×", middot: "·", bull: "•", minus: "−", numero: "№", sect: "§", frac12: "½" };
export const plain = (text: string): string => text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,9});/gi, (whole, name: string) => {
  if (name[0] !== "#") return NAMED[name.toLowerCase()] ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
});

function tree(html: string): Node {
  const root: Node = { tag: "#", attrs: {}, kids: [], up: null, deep: 0 };
  // By hand and not by one expression: on a broken page an expression starts over from every sign.
  const low = html.toLowerCase(), none = new Set<string>();
  const past = (sign: string, from: number) => { if (none.has(sign)) return -1; const to = low.indexOf(sign, from); if (to < 0) none.add(sign); return to; };
  let at = root, count = 0, now = 0;
  while (now < html.length && (count += 1) <= 120_000) {
    const open = html.indexOf("<", now);
    if (open !== now) { at.kids.push(html.slice(now, open < 0 ? undefined : open)); if (open < 0) break; now = open; }
    if (html.startsWith("<!--", now)) { const to = past("-->", now); now = to < 0 ? html.length : to + 3; continue; }
    const head = /^<(\/?)([a-z][a-z0-9:-]{0,40})/i.exec(html.slice(now, now + 48));
    let end = now + 1, quote = "";
    // The end of the tag: a ">" outside of quotes, not farther than a long picture in the attributes.
    for (const stop = Math.min(html.length, now + 20_000); end < stop; end += 1) {
      const sign = html[end]!;
      if (quote) { if (sign === quote) quote = ""; } else if (sign === ">" || sign === "<") break; else if (head && (sign === '"' || sign === "'") && html[end - 1] === "=") quote = sign;
    }
    if (!head || html[end] !== ">") { if (!head && html[now + 1] !== "!" && html[now + 1] !== "?") at.kids.push("<"); now = html[end] === ">" ? end + 1 : Math.max(now + 1, html[end] === "<" ? end : now + 1); continue; }
    const tag = head[2]!.toLowerCase(), rest = html.slice(now + head[0].length, end);
    now = end + 1;
    if (head[1]) {
      for (let one: Node | null = at, deep = 0; one && one !== root && deep < 40; one = one.up, deep += 1) if (one.tag === tag) { at = one.up ?? root; break; }
      continue;
    }
    if (/^(?:script|style|noscript|svg|template|textarea)$/.test(tag)) { const to = /\/\s*$/.test(rest) ? now : past(`</${tag}`, now); if (to >= 0) now = to; continue; }
    if (SELF.has(tag) && at.tag === tag && at.up) at = at.up;
    else if (at.tag === "p" && at.up && /^(?:p|div|h[1-6]|ul|ol|table|figure|blockquote|section|article)$/.test(tag)) at = at.up;
    const attrs: Record<string, string> = {};
    for (const one of rest.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[one[1]!.toLowerCase()] ??= plain(one[2] ?? one[3] ?? one[4] ?? "");
    const node: Node = { tag, attrs, kids: [], up: at, deep: at.deep + 1 };
    at.kids.push(node);
    if (node.deep < 160 && !VOID.has(tag) && !/\/\s*$/.test(rest)) at = node;
  }
  return root;
}
const skip = (node: Node) => DROP.has(node.tag) || node.attrs.hidden !== undefined || /display:\s*none/i.test(node.attrs.style ?? "") || BAD.test(`${node.attrs.class ?? ""} ${node.attrs.id ?? ""}`) && !/^(?:html|body|article|main)$/.test(node.tag);
const words = (node: Node | string): string => typeof node === "string" ? node : skip(node) ? "" : node.tag === "br" ? "\n" : node.kids.map(words).join("");
const tidy = (text: string) => plain(text).replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim();
const linked = (node: Node | string): number => typeof node === "string" || skip(node) ? 0 : node.tag === "a" ? tidy(words(node)).length : node.kids.reduce((sum, one) => sum + linked(one), 0);
function* walk(node: Node): Generator<Node> { for (const one of node.kids) if (typeof one !== "string" && !skip(one)) { yield one; yield* walk(one); } }

function picture(node: Node, base: string): string {
  const { attrs } = node, sets = [attrs["data-srcset"], attrs.srcset].flatMap((set) => set ? [set.split(/,\s+/).map((one) => one.trim().split(/\s+/)).sort((a, b) => (parseFloat(b[1] ?? "0") || 0) - (parseFloat(a[1] ?? "0") || 0)).find((one) => (parseFloat(one[1] ?? "0") || 0) <= 1_600)?.[0]] : []);
  const width = Number(attrs.width ?? 0);
  if (width && width < 200) return "";
  for (const raw of [attrs["data-src"], attrs["data-original"], attrs["data-lazy-src"], ...sets, attrs.src]) {
    if (!raw || raw.startsWith("data:")) continue;
    try {
      const url = new URL(raw, base);
      if (!/^https?:$/.test(url.protocol) || /(?:pixel|counter|logo|avatar|sprite|icon|blank|spacer)[^/]*$/i.test(url.pathname) || /\.svg$/i.test(url.pathname)) return "";
      url.protocol = "https:";
      return url.toString().slice(0, 1_500);
    } catch { /* the next one */ }
  }
  return "";
}

function blocksOf(top: Node, base: string): ArticleBlock[] {
  const out: ArticleBlock[] = [], seen = new Set<string>();
  const say = (kind: "p" | "h" | "q" | "li", raw: string) => {
    for (const piece of kind === "p" ? raw.split(/\n\s*\n/) : [raw]) {
      const text = tidy(piece);
      if (text.length < (kind === "p" ? 2 : 3) || seen.has(text) || /^(?:читайте также|читать также|смотрите также|подпис(?:ывайтесь|аться)|реклама|поделиться|фото:|видео:|источник:)/i.test(text) && text.length < 160 || /^©|все права защищены|all rights reserved/i.test(text) && text.length < 400) continue;
      seen.add(text);
      out.push({ kind, text: text.slice(0, 6_000) });
    }
  };
  const go = (node: Node) => {
    let loose = "";
    const flush = () => { if (loose.trim()) say("p", loose); loose = ""; };
    for (const one of node.kids) {
      if (typeof one === "string") { loose += one; continue; }
      if (skip(one)) continue;
      if (one.tag === "br") loose += "\n";
      else if (one.tag === "img") {
        const src = picture(one, base);
        if (src && !seen.has(src)) { flush(); seen.add(src); out.push({ kind: "img", src, text: tidy(one.attrs.alt ?? "").slice(0, 300) }); }
      } else if (/^h[1-6]$/.test(one.tag)) { flush(); if (one.tag !== "h1") say("h", words(one)); }
      else if (one.tag === "blockquote") { flush(); say("q", words(one)); }
      else if (one.tag === "li") { flush(); if (linked(one) < tidy(words(one)).length * 0.7) say("li", words(one)); }
      else if (one.tag === "figcaption") { flush(); const last = out.at(-1); if (last?.kind === "img") last.text = tidy(words(one)).slice(0, 300); }
      else if (one.tag === "p") {
        flush();
        for (const inside of walk(one)) if (inside.tag === "img") { const src = picture(inside, base); if (src && !seen.has(src)) { seen.add(src); out.push({ kind: "img", src, text: tidy(inside.attrs.alt ?? "").slice(0, 300) }); } }
        const text = tidy(words(one)), links = linked(one);
        if (!(links > text.length * 0.75 && text.length < 220)) say("p", words(one).replace(/\n/g, "\n\n"));
      } else if (INLINE.test(one.tag) && ![...walk(one)].some((kid) => /^(?:p|div|img|h[1-6]|ul|ol|figure|blockquote)$/.test(kid.tag))) loose += words(one);
      else { flush(); go(one); }
    }
    flush();
  };
  go(top);
  return out;
}

const meta = (html: string, name: string): string => {
  for (const hit of html.matchAll(/<meta\b[^<>]{0,4000}>/gi)) if (new RegExp(`(?:property|name|itemprop)\\s*=\\s*["']${name}["']`, "i").test(hit[0])) { const value = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(hit[0]); if (value) return tidy(value[1] ?? value[2] ?? ""); }
  return "";
};
type Linked = { articleBody?: unknown; author?: unknown; "@graph"?: unknown };
function linkedData(html: string): { body: string; author: string } {
  let body = "", author = "";
  const look = (one: unknown, deep = 0) => {
    if (!one || typeof one !== "object" || deep > 4) return;
    if (Array.isArray(one)) { one.slice(0, 50).forEach((item) => look(item, deep + 1)); return; }
    const row = one as Linked, first = Array.isArray(row.author) ? row.author[0] as unknown : row.author;
    if (typeof row.articleBody === "string" && row.articleBody.length > body.length) body = row.articleBody;
    const name = typeof first === "string" ? first : (first as { name?: unknown } | null | undefined)?.name;
    if (!author && typeof name === "string") author = tidy(name).slice(0, 100);
    look(row["@graph"], deep + 1);
  };
  for (const hit of html.matchAll(/<script\b[^<>]{0,300}application\/ld\+json[^<>]{0,300}>([\s\S]{0,400000}?)<\/script/gi)) try { look(JSON.parse(hit[1]!.replace(/\p{Cc}+/gu, " "))); } catch { /* a broken block */ }
  return { body, author };
}
const weight = (blocks: ArticleBlock[]) => blocks.reduce((sum, one) => sum + (one.kind === "img" ? 0 : one.text.length), 0);

export function readArticle(page: string, base: string): Article | null {
  const html = page.slice(0, 3_000_000);
  const root = tree(html), score = new Map<Node, number>();
  for (const node of walk(root)) {
    if (node.tag !== "p" && !(node.tag === "div" && node.kids.some((one) => typeof one === "string" && one.trim().length > 60))) continue;
    // Of a block without paragraphs only its own words count, not those of the blocks inside.
    const near = node.tag === "p" ? node.kids : node.kids.filter((one) => typeof one === "string" || INLINE.test(one.tag));
    const text = tidy(near.map(words).join("")), own = text.length - near.reduce((sum, one) => sum + linked(one), 0) * 1.5;
    if (own < 40) continue;
    const points = Math.min(own, 900) + (text.match(/[,.—]/g)?.length ?? 0) * 4;
    const at = node.tag === "div" ? node : node.up;
    if (at) score.set(at, (score.get(at) ?? 0) + points);
    if (at?.up) score.set(at.up, (score.get(at.up) ?? 0) + points * 0.55);
    if (at?.up?.up) score.set(at.up.up, (score.get(at.up.up) ?? 0) + points * 0.25);
  }
  let best: Node | null = null, most = 0;
  for (const [node, points] of score) {
    const good = /^(?:article|main)$/.test(node.tag) || /articlebody|article[_-]?(?:body|text|content)|post[_-]?(?:body|content|text)|entry-content|news[_-]?(?:text|body)|topic-body/i.test(`${node.attrs.itemprop ?? ""} ${node.attrs.class ?? ""} ${node.attrs.id ?? ""}`) ? 1.35 : 1;
    if (points * good > most) { most = points * good; best = node; }
  }
  let blocks = best ? blocksOf(best, base) : [];
  const data = linkedData(html);
  if (data.body.length > 300 && weight(blocks) < data.body.length * 0.6) {
    const pieces = plain(data.body).replace(/<[^>]+>/g, "\n").split(/\n+/).map(tidy).filter((one) => one.length > 1);
    // Some papers write the whole article in one line.
    const lines = pieces.length > 1 ? pieces : (pieces[0] ?? "").match(/(?:[^.!?…]+[.!?…]+["»”]?\s*){1,3}|.+$/g)?.map((one) => one.trim()) ?? [];
    blocks = [...lines.map((text): ArticleBlock => ({ kind: "p", text: text.slice(0, 6_000) })), ...blocks.filter((one) => one.kind === "img")];
  }
  if (weight(blocks) < 100) return null;
  const title = meta(html, "og:title") || tidy(/<h1\b[^<>]{0,1000}>([\s\S]{0,2000}?)<\/h1/i.exec(html)?.[1]?.replace(/<[^>]+>/g, " ") ?? "") || tidy(/<title\b[^<>]{0,300}>([\s\S]{0,1000}?)<\/title/i.exec(html)?.[1] ?? "");
  let image = "";
  try { const url = new URL(meta(html, "og:image"), base); url.protocol = "https:"; image = meta(html, "og:image") ? url.toString() : ""; } catch { /* no picture */ }
  const file = (url: string) => url.split("?")[0]!.split("/").at(-1);
  const first = blocks[0];
  // The big picture of the page often stands first in the text too.
  if (first?.kind === "img" && image && (file(first.src) === file(image) || !blocks.slice(1).some((one) => one.kind === "img"))) blocks = blocks.slice(1);
  return { title: title.slice(0, 300), author: (meta(html, "author") || data.author).slice(0, 100), image, blocks: blocks.filter((one) => one.kind === "img" || one.text !== title).slice(0, 300) };
}
