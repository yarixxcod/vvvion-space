import { parseFragment, type DefaultTreeAdapterTypes as Html } from "parse5";
import { splitChatCards } from "./chat-card-fences.ts";

const TAGS = [
  "div", "section", "header", "footer", "h3", "h4", "p", "strong", "em", "small", "span",
  "ul", "ol", "li", "dl", "dt", "dd", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
] as const;
const PRESETS = ["summary", "grid", "metric", "label", "value", "badge", "accent", "muted", "positive", "warning"] as const;

type CardTag = (typeof TAGS)[number];
type CardStyle = (typeof PRESETS)[number];
export type ChatCardNode = string | { tag: CardTag; presets: CardStyle[]; children: ChatCardNode[] };
const tags = new Set<string>(TAGS);
const presets = new Set<string>(PRESETS);
const MAX_SIZE = 12_000;
const MAX_NODES = 160;
const MAX_DEPTH = 10;
const HTML_NS = "http://www.w3.org/1999/xhtml";

/** Translate only a small, HTML-namespace vocabulary to inert nodes.
 * No browser raw-HTML sink, no source styles or attributes escape this boundary. */
export function parseChatCard(source: string): ChatCardNode[] | null {
  if (source.length > MAX_SIZE || new TextEncoder().encode(source).length > MAX_SIZE || !source.trim()) return null;
  try {
    const fragment = parseFragment(source, { scriptingEnabled: false });
    let remaining = MAX_NODES, hasText = false, hasElement = false;
    function walk(children: Html.ChildNode[], depth: number): ChatCardNode[] {
      if (!children.length) return [];
      if (depth > MAX_DEPTH) throw new Error("card-depth");
      const result: ChatCardNode[] = [];
      for (const node of children) {
        if (--remaining < 0) throw new Error("card-count");
        if (node.nodeName === "#comment") continue;
        if ("value" in node && node.nodeName === "#text") {
          hasText ||= Boolean(node.value.trim());
          result.push(node.value);
          continue;
        }
        if (!("tagName" in node) || node.namespaceURI !== HTML_NS || !tags.has(node.tagName))
          throw new Error("card-tag");
        hasElement = true;
        if (node.attrs.some(attr => attr.name !== "class" || attr.namespace || attr.prefix))
          throw new Error("card-attribute");
        const classes = [...new Set((node.attrs[0]?.value ?? "").trim().split(/\s+/).filter(Boolean))];
        if (classes.length > 4 || classes.some(value => !presets.has(value))) throw new Error("card-preset");
        result.push({ tag: node.tagName as CardTag, presets: classes as CardStyle[], children: walk(node.childNodes, depth + 1) });
      }
      return result;
    }
    const result = walk(fragment.childNodes, 0);
    return hasText && hasElement ? result : null;
  } catch {
    return null;
  }
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function safeHtml(nodes: ChatCardNode[]): string {
  return nodes.map(node => {
    if (typeof node === "string") return escapeHtml(node);
    // Prefix the preset classes just as in the transcript. They cannot select
    // styles outside the cards even in viewers that render exported HTML.
    const attr = node.presets.length ? ` class="${node.presets.map(name => `vv-card-${name}`).join(" ")}"` : "";
    return `<${node.tag}${attr}>${safeHtml(node.children)}</${node.tag}>`;
  }).join("");
}

function isElement(node: ChatCardNode): node is Exclude<ChatCardNode, string> {
  return typeof node !== "string";
}
function nonempty(nodes: ChatCardNode[]) {
  return nodes.filter(node => isElement(node) || node.trim());
}
function markdownText(nodes: ChatCardNode[]): string {
  return nodes.map(node => typeof node === "string" ? node : markdownText(node.children)).join("")
    .replace(/\s+/g, " ").trim();
}
function cellText(node: Exclude<ChatCardNode, string>) {
  return escapeHtml(markdownText(node.children)).replace(/[\\|`*_[\]~!]/g, "\\$&");
}
function markdownTable(nodes: ChatCardNode[]) {
  const [table] = nonempty(nodes);
  if (!table || !isElement(table) || table.tag !== "table" || nonempty(nodes).length !== 1)
    return null;
  const rows: Exclude<ChatCardNode, string>[][] = [];
  let caption = "";
  for (const section of nonempty(table.children)) {
    if (!isElement(section)) return null;
    if (section.tag === "caption") {
      if (caption) return null;
      caption = cellText(section);
      continue;
    }
    if (section.tag !== "thead" && section.tag !== "tbody" && section.tag !== "tfoot") return null;
    for (const row of nonempty(section.children)) {
      if (!isElement(row) || row.tag !== "tr") return null;
      const cells = nonempty(row.children);
      if (!cells.length || !cells.every(isElement)) return null;
      if (!cells.every(cell => cell.tag === "th" || cell.tag === "td")) return null;
      rows.push(cells);
    }
  }
  const header = rows.shift();
  if (!header?.every(cell => cell.tag === "th") || !rows.length ||
    !rows.every(row => row.length === header.length && row.every(cell => cell.tag === "td"))) return null;
  function simpleContent(cells: Exclude<ChatCardNode, string>[]): boolean {
    return cells.every(cell => cell.children.every(child => typeof child === "string" ||
      (["strong", "em", "small", "span"].includes(child.tag) && simpleContent([child]))));
  }
  if (!simpleContent(header) || !rows.every(simpleContent)) return null;
  const line = (cells: string[]) => "| " + cells.join(" | ") + " |";
  return [
    caption ? `**${caption}**\n` : "",
    line(header.map(cellText)),
    line(header.map(() => "---")),
    ...rows.map(row => line(row.map(cellText))),
  ].filter(Boolean).join("\n");
}

/** A simple title + table card exports as GFM without losing its title.
 * Richer layouts (metrics, extra content or nonrectangular tables) retain HTML. */
function tableCardMarkdown(nodes: ChatCardNode[], nested = false): string | null {
  const direct = markdownTable(nodes);
  if (direct) return direct;
  const pieces = nonempty(nodes);
  if (pieces.length === 1 && isElement(pieces[0]!) &&
    !nested && (pieces[0].tag === "section" || pieces[0].tag === "div")) {
    return tableCardMarkdown(pieces[0].children, true);
  }
  if (pieces.length === 2 && isElement(pieces[0]!) && ["h3", "h4"].includes(pieces[0].tag)) {
    const heading = cellText(pieces[0]);
    const table = markdownTable(pieces.slice(1));
    if (heading && table) return `### ${heading.replace(/#/g, "\\#")}\n\n${table}`;
  }
  return null;
}

/** Simple tables are native GFM. Otherwise retain sanitized HTML inside a
 * standard fence: not active HTML in third-party Markdown renderers. */
export function exportChatCards(text: string, unavailable = "[Inline visual unavailable]"): string {
  return splitChatCards(text).map((part, index, parts) => {
    if (part.kind === "markdown") return part.text;
    const nodes = part.closed && !part.overflow ? parseChatCard(part.html) : null;
    if (!nodes) return `\n\n${unavailable}${index < parts.length - 1 ? "\n\n" : ""}`;
    const table = tableCardMarkdown(nodes);
    if (table) return `\n\n${table}${index < parts.length - 1 ? "\n\n" : ""}`;
    const source = safeHtml(nodes).trim();
    const lengths = [...source.matchAll(/`+/g)].map(match => match[0].length);
    const fence = "`".repeat(1 + Math.max(2, ...lengths));
    return `\n\n${fence}html\n${source}\n${fence}${index < parts.length - 1 ? "\n\n" : ""}`;
  }).join("");
}
