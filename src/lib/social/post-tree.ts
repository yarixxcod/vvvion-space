import { parseFragment } from "parse5";
import { styleOf, type PostStyle } from "./post-color.ts";
import { postLooksRich, renderPostHtml } from "./post-rich.ts";

/**
 * A post as a tree that a native screen draws by itself. The HTML is first cleaned by the same rules as on the site, and only what
 * can be drawn is left.
 */
export type PostNode = string | { t: string; s?: PostStyle; k?: PostNode[]; href?: string; src?: string; alt?: string; open?: true };

const parse = (html: string) => parseFragment(html);
type Parsed = ReturnType<typeof parse>["childNodes"][number];
const SAME: Record<string, string> = { strong: "b", em: "i", del: "s", thead: "", tbody: "", figure: "div", figcaption: "small" };

function read(node: Parsed, depth: number): PostNode[] {
  if (node.nodeName === "#text" && "value" in node) return node.value ? [node.value] : [];
  if (!("tagName" in node) || depth > 40) return [];
  const attrs = new Map(node.attrs.map((item) => [item.name, item.value]));
  const children = node.childNodes.flatMap((child) => read(child, depth + 1));
  const tag = SAME[node.tagName] ?? node.tagName;
  if (!tag) return children;
  const style = styleOf(attrs.get("style"));
  const href = tag === "a" ? attrs.get("href") : undefined;
  const src = tag === "img" ? attrs.get("src") : undefined;
  if (tag === "span" && !style) return children;
  return [{
    t: tag, ...(style ? { s: style } : {}), ...(children.length ? { k: children } : {}), ...(href ? { href } : {}),
    ...(src ? { src, alt: attrs.get("alt") ?? "" } : {}), ...(attrs.has("open") ? { open: true as const } : {}),
  }];
}

/** Null: a plain text that is drawn as it is. */
export function postTree(body: string): PostNode[] | null {
  if (!postLooksRich(body)) return null;
  return parse(renderPostHtml(body)).childNodes.flatMap((node) => read(node, 0));
}
/** What a post says, for a quote or a notification. */
export function treeText(nodes: PostNode[]): string {
  return nodes.map((node) => typeof node === "string" ? node : treeText(node.k ?? []) + (/^(?:p|div|h[1-4]|li|tr|br|pre|blockquote)$/.test(node.t) ? "\n" : "")).join("");
}
