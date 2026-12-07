import type { Source } from "@/lib/ai/types";
import { previewMetadata } from "@/lib/link-preview-meta";
import { publicFetch } from "@/lib/security/net-guard";

const MAX_IMAGE_BYTES = 4_000_000;
const MAX_SEARCH_BYTES = 220_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export const webImageTool = {
  type: "function" as const,
  function: {
    name: "send_web_image",
    description: "Find and attach an existing image with its source. Supply a concise search query for the selected search engine or a public HTTPS image/page URL. Do not use this to generate an image.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, url: { type: "string" } },
      additionalProperties: false,
    },
  },
};

async function readBytes(response: Response, limit: number, prefix = false) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Пустой ответ");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (!response.ok || (!prefix && Number(response.headers.get("content-length")) > limit)) throw new Error("Не удалось загрузить файл");
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > limit - size) {
        if (!prefix) throw new Error("Файл слишком большой");
        chunks.push(value.subarray(0, limit - size));
        size = limit;
        break;
      }
      size += value.byteLength;
      chunks.push(value);
      if (prefix && size === limit) break;
    }
    return Buffer.concat(chunks, size);
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function matchesImage(mime: string, bytes: Buffer) {
  if (bytes.length < 32) return false;
  if (mime === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/webp") return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6));
}

function publicUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2_000) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

type FoundImage = { dataUrl: string; source: Source };
type ImageCandidate = { url: URL; source: Source };
type ImageSearch = (query: string, signal: AbortSignal) => Promise<Source[]>;

function pageImages(html: string, source: URL) {
  // Only metadata and editorial images; never run page scripts or load icons,
  // image grids, tracking pixels or backgrounds as a substitute for a photo.
  const safeHtml = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const metadata = previewMetadata(safeHtml, source.href);
  const candidates = new Set<string>();
  const add = (raw: string | undefined) => {
    if (!raw || candidates.size >= 3) return;
    try {
      const url = publicUrl(new URL(raw.replace(/&amp;/gi, "&"), source).href);
      if (!url || url.href === source.href || /(?:^|[\/_\-.])(?:logo|favicon|placeholder|avatar|pixel|spacer|sprite)(?:[\/_\-.]|$)/i.test(url.pathname)) return;
      candidates.add(url.href);
    } catch { /* malformed attribute */ }
  };
  add(metadata.image);
  const article = /<article\b[^>]*>([\s\S]*?)(?:<\/article\s*>|$)/i.exec(safeHtml)?.[1] ?? "";
  for (const figure of article.matchAll(/<figure\b[^>]*>([\s\S]*?)(?:<\/figure\s*>|$)/gi)) {
    const tag = /<img\b[^>]{1,3000}>/i.exec(figure[1])?.[0];
    if (!tag) continue;
    const attrs = new Map<string, string>();
    for (const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const key = a[1].toLowerCase();
      if (!attrs.has(key)) attrs.set(key, a[2] ?? a[3] ?? a[4]);
    }
    if (["width", "height"].some(key => {
      const dimension = attrs.get(key);
      return dimension && /^\d+$/.test(dimension) && Number(dimension) < 160;
    })) continue;
    add(attrs.get("data-src") || attrs.get("data-lazy-src") || attrs.get("src"));
    if (candidates.size >= 3) break;
  }
  return { title: metadata.title, urls: [...candidates] };
}

async function download({ url, source }: ImageCandidate, signal: AbortSignal, inspectPage = true): Promise<FoundImage> {
  for (let i = 0; i <= 2; i++) {
    signal.throwIfAborted();
    const init = {
      signal, redirect: "manual" as const,
      headers: { accept: [...IMAGE_TYPES, ...(inspectPage ? ["text/html;q=0.6"] : [])].join(", "), "user-agent": "VVVionSpace/3.0 (https://vvvion.space/about)" },
    };
    const response = await publicFetch(url.href, init, { hops: 0, timeoutMs: 5_000, ipv4Only: true });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      const next = location && publicUrl(new URL(location, url).href);
      if (!next) break;
      url = next;
      continue;
    }
    const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (inspectPage && mime === "text/html") {
      const page = pageImages((await readBytes(response, MAX_SEARCH_BYTES, true)).toString(), url);
      const cited = { ...source, title: source.title || page.title, url: url.href };
      for (const raw of page.urls) {
        const image = publicUrl(raw);
        if (!image || signal.aborted) continue;
        try {
          return await download({ url: image, source: cited }, signal, false);
        } catch { /* try the next editorial candidate from this same page */ }
      }
      break;
    }
    if (!IMAGE_TYPES.includes(mime)) {
      await response.body?.cancel().catch(() => undefined);
      break;
    }
    const bytes = await readBytes(response, MAX_IMAGE_BYTES);
    if (matchesImage(mime, bytes)) return { dataUrl: `data:${mime};base64,${bytes.toString("base64")}`, source: { ...source, title: source.title || url.hostname } };
    break;
  }
  throw new Error("Изображение недоступно");
}

export async function findWebImage(input: Record<string, unknown>, parent: AbortSignal, search?: ImageSearch) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(22_000)]);
  const url = publicUrl(input.url);
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 150) : "";
  if (!url && query.length < 2) return null;
  async function firstImage(candidates: ImageCandidate[]) {
    for (const candidate of candidates) {
      if (signal.aborted) break;
      try {
        const candidateSignal = AbortSignal.any([signal, AbortSignal.timeout(4_000)]);
        return await download(candidate, candidateSignal);
      } catch {
        // Continue when a search result cannot deliver its file.
      }
    }
    return null;
  }

  if (url) {
    const found = await firstImage([{ url, source: { title: "", url: url.href, snippet: "" } }]);
    if (found || signal.aborted || query.length < 2) return found;
  }
  if (!search || signal.aborted || query.length < 2) return null;
  const sources = await search(query, signal);
  const seen = new Set<string>(url ? [url.href] : []);
  const candidates: ImageCandidate[] = [];
  for (const source of sources) {
    const page = publicUrl(source.url);
    if (!page || seen.has(page.href)) continue;
    seen.add(page.href);
    candidates.push({ url: page, source });
    if (candidates.length === 4) break;
  }
  return firstImage(candidates);
}


export function createWebImageAttachment({ signal, attached, attach, search }: {
  signal: AbortSignal;
  search?: ImageSearch;
  attached: () => boolean;
  attach: (image: FoundImage) => Promise<string | void>;
}): (_name: string, args: unknown) => Promise<string> {
  const attempted = new Set<string>();
  let pending = false;
  return async (_name, args) => {
    if (attached()) return JSON.stringify({ attached: true, alreadyAttached: true });
    if (pending) return JSON.stringify({ pending: true });
    const input = args && typeof args === "object" && !Array.isArray(args) ? args as Record<string, unknown> : {};
    const query = typeof input.query === "string" ? input.query.trim().slice(0, 150) : "";
    const url = typeof input.url === "string" ? input.url.trim() : "";
    if (query.length < 2 && !publicUrl(url)) return JSON.stringify({ error: "Укажи тему или прямую HTTPS-ссылку на изображение" });
    const key = JSON.stringify([query.toLowerCase(), publicUrl(url)?.href ?? ""]);
    if (attempted.has(key)) return JSON.stringify({ error: "Этот запрос уже проверен. Уточни тему или пришли прямую ссылку" });
    if (attempted.size >= 3) return JSON.stringify({ error: "За три разных запроса подходящее изображение скачать не удалось" });
    attempted.add(key);
    pending = true;
    try {
      const found = await findWebImage({ query, url }, signal, search);
      if (!found || signal.aborted) return JSON.stringify({ error: "Не удалось найти или скачать подходящее изображение" });
      const error = await attach(found);
      return JSON.stringify(error ? { error } : { attached: true, source: found.source });
    } catch {
      return JSON.stringify({ error: "Не удалось прикрепить изображение" });
    } finally {
      pending = false;
    }
  };
}
