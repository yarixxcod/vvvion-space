import { chatTarget } from "./chat-links.ts";
export type LinkPreview = { title: string; description: string; image?: string };
function clean(value: string, cap: number) {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi, (entity) => {
      const named: Record<string, string> = {
        "&amp;": "&",
        "&quot;": '"',
        "&apos;": "'",
        "&lt;": "<",
        "&gt;": ">",
        "&nbsp;": " ",
      };
      if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
      const n =
        entity[2].toLowerCase() === "x"
          ? parseInt(entity.slice(3), 16)
          : parseInt(entity.slice(2), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);
}
export function previewMetadata(html: string, source: string): LinkPreview {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]{0,6000}>/gi) || []) {
    const attrs = new Map<string, string>();
    for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
      attrs.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4]);
    const key = (attrs.get("property") || attrs.get("name") || "").toLowerCase();
    if (!meta.has(key)) meta.set(key, attrs.get("content") || "");
  }
  const title = clean(
    meta.get("og:title") ||
      meta.get("twitter:title") ||
      /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ||
      new URL(source).hostname,
    180,
  );
  const description = clean(meta.get("og:description") || meta.get("description") || "", 320);
  let image: string | undefined;
  try {
    const imageValue = meta.get("og:image") || meta.get("twitter:image");
    if (!imageValue) return { title, description };
    const raw = new URL(imageValue, source);
    if (raw.protocol === "https:" && chatTarget(raw.href) && raw.href !== source) image = raw.href;
  } catch {
    /* Optional thumbnail. */
  }
  return { title, description, ...(image ? { image } : {}) };
}
