import type { Source } from "@/lib/ai/types";
import { previewMetadata } from "@/lib/link-preview-meta";
import { publicFetch } from "@/lib/security/net-guard";

const MAX_IMAGE_BYTES = 4_000_000;
const MAX_SEARCH_BYTES = 512_000;
const PHOTO_BUDGET_MS = 44_000;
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
type ImageCandidate = { url: URL; source: Source; query?: string };
type ImageSearch = (query: string, signal: AbortSignal) => Promise<Source[] | { sources: Source[]; status: "found" | "empty" | "unavailable" }>;

function attributes(tag: string) {
  const attrs = new Map<string, string>();
  for (const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const key = a[1].toLowerCase();
    if (!attrs.has(key)) attrs.set(key, a[2] ?? a[3] ?? a[4]);
  }
  return attrs;
}

const PLACEHOLDER = /(?:^|[/_.-])(?:logo|favicon|placeholder|default|avatar|pixel|spacer|sprite|dummy|fallback|stub|empty|(?:no|not|without)[_\-.]?(?:image|img|photo|picture)|(?:image|img|photo)[_\-.]?(?:missing|unavailable)|bez[_\-.]?foto)(?:[/_.-]|$)/iu;
function notPhoto(url: URL) {
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* leave malformed escapes alone */ }
  return PLACEHOLDER.test(path);
}

function genericCatalog(url: URL, title: string) {
  const pathname = url.pathname.replace(/\/+$/, "");
  return /^(?:|\/(?:catalog(?:ue)?|category|categories|search|shop|products|items|katalog))(?:\.(?:html?|php))?$/i.test(pathname) ||
    /^(?:catalog(?:ue)?|каталог|результаты поиска|search results)\s*(?:$|[|—–:-])/iu.test(title.trim());
}

function identity(value: string): Set<string> {
  return new Set((value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length >= 4 && !/^(?:photo|image|picture|product|packaging|pharmacy|nasal|spray|online|price|shop|drug|buy|almaty|kazakhstan|фото\p{L}*|картин\p{L}*|изображен\p{L}*|товар\p{L}*|упаков\p{L}*|аптек\p{L}*|спрей|назальн\p{L}*|алмат\p{L}*|казахстан\p{L}*|цена|купить)$/u.test(word) && /\p{L}/u.test(word)));
}

const CYRILLIC = new Map([...("абвгдежзийклмнопрстуфхцчшщъыьэюяё")].map((letter, i) =>
  [letter, "a b v g d e zh z i i k l m n o p r s t u f h ts ch sh shch '' i '' e yu ya e".split(" ")[i].replace(/'/g, "")]));
function productWord(word: string) {
  if (word.length < 6) return word;
  if (!/^[a-zа-яё]+$/u.test(word)) return word;
  return [...word].map(letter => CYRILLIC.get(letter) ?? letter).join("")
    .replace(/x/g, "ks").replace(/y/g, "i").replace(/(.{7})e$/, "$1");
}

function identityScore(expected: Set<string>, names: unknown[]) {
  const actual = new Set([...identity(names.filter(value => typeof value === "string").join(" ").slice(0, 600))].map(productWord));
  return [...expected].filter(word => actual.has(productWord(word))).length;
}

function productVariantMatches(query: string, values: unknown[]) {
  const actual = values.filter(value => typeof value === "string").join(" ").slice(0, 600);
  const extract = (text: string) => {
    const lower = text.normalize("NFKC").toLowerCase();
    const forms = [
      /(?:^|[^\p{L}])(?:sprays?|спре[йяеию])(?=$|[^\p{L}])/u,
      /(?:^|[^\p{L}])(?:drops?|капл\p{L}*)(?=$|[^\p{L}])/u,
      /(?:^|[^\p{L}])(?:tablets?|таблет\p{L}*)(?=$|[^\p{L}])/u,
    ].flatMap((format, i) => format.test(lower) ? [i] : []);
    const measures = [...lower.matchAll(/(\d+(?:[.,]\d+)?)\s*(%|ml|мл|mg|мг)(?![\p{L}])/gu)]
      .map(match => Number(match[1].replace(",", ".")) + ":" + match[2].replace("мл", "ml").replace("мг", "mg"));
    return { forms, measures };
  };
  const needs = extract(query);
  const provided = extract(actual);
  return (!needs.forms.length || needs.forms.some(form => provided.forms.includes(form))) &&
    needs.measures.every(measure => provided.measures.includes(measure));
}

function schemaType(row: Record<string, unknown>, kinds: readonly string[]) {
  return (Array.isArray(row["@type"]) ? row["@type"] : [row["@type"]]).some(
    type => typeof type === "string" && kinds.includes(type.split(/[:/#]/).at(-1) ?? ""),
  );
}

function schemaUrls(value: unknown, count = 0): string[] {
  if (count > 2) return [];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.slice(0, 8).flatMap(item => schemaUrls(item, count + 1)).slice(0, 8);
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  return [row.contentUrl, row.url, row.thumbnailUrl, row["@id"]].filter((item): item is string => typeof item === "string");
}

function structuredSubjects(html: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  function visit(node: unknown, depth = 0) {
    if (!node || typeof node !== "object" || depth > 3 || rows.length >= 40) return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 32)) visit(item, depth + 1);
      return;
    }
    const row = node as Record<string, unknown>;
    rows.push(row);
    // Never traverse recommendation carousels, offers or ItemList entries.
    for (const child of [row["@graph"], row.mainEntity]) visit(child, depth + 1);
  }
  let scripts = 0;
  for (const tag of html.matchAll(/<script\b([^>]{0,2000})>([\s\S]*?)(?:<\/script\s*>|$)/gi)) {
    if (attributes(tag[1]).get("type")?.toLowerCase().trim() !== "application/ld+json") continue;
    if (++scripts > 10) break;
    if (tag[2].length > 110_000) continue;
    try { visit(JSON.parse(tag[2])); } catch { /* A malformed schema record isn't fatal. */ }
  }
  return rows;
}

function galleryImages(html: string, add: (image?: string) => void) {
  // Only declared product galleries, never a site-wide scan of unrelated
  // recommendation/sidebar thumbnails. Prefer a direct large media link.
  for (const list of html.matchAll(/<ul\b([^>]{1,2000})>([\s\S]*?)(?:<\/ul\s*>|$)/gi)) {
    const attrs = attributes(list[1]);
    if (!/\bproduct(?:__|-)(?:image-)?gallery\b/i.test(attrs.get("class") ?? "") &&
        !/^(?:myGalleryID|product[-_]?gallery)$/i.test(attrs.get("id") ?? "")) continue;
    for (const item of list[2].matchAll(/<li\b([^>]{0,1500})>([\s\S]*?)(?:<\/li\s*>|$)/gi)) {
      const image = /<img\b[^>]{1,3000}>/i.exec(item[2])?.[0];
      const imageAttrs = attributes(image || "");
      add(attributes(item[1]).get("data-src"));
      add(imageAttrs.get("data-src") || imageAttrs.get("src"));
    }
    break;
  }
}

function pageImages(html: string, source: URL, query: string) {
  // Schema is parsed as bounded plain data only, never executed.
  const uncommented = html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  const safeHtml = uncommented.replace(/<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "");
  const metadata = previewMetadata(safeHtml, source.href);
  const candidates = new Set<string>();
  const catalog = genericCatalog(source, metadata.title);
  const add = (raw: string | undefined) => {
    if (!raw || candidates.size >= 5) return;
    try {
      const url = publicUrl(new URL(raw.replace(/&amp;/gi, "&"), source).href);
      if (!url || url.href === source.href || notPhoto(url)) return;
      candidates.add(url.href);
    } catch { /* malformed attribute */ }
  };
  const expected = identity(query);
  const productIntent = /\b(?:product|packaging|pharmacy|drug|nasal|medication)\b|аптек|упаков|лекарств|назальн/iu.test(query);
  const schemas = structuredSubjects(uncommented.replace(/<(style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ""));
  const products = schemas.filter(row => schemaType(row, ["Product", "ProductModel", "IndividualProduct", "Drug"]));
  if (catalog) return { title: metadata.title, urls: [] };
  if (products.length) {
    const matches = products.map(row => ({ row, score: identityScore(expected, [row.name, row.alternateName, row.activeIngredient, row.sku, row.mpn]) }))
      .filter(product => (product.score > 0 || (!query && products.length === 1)) && productVariantMatches(query,
        [product.row.name, product.row.alternateName, product.row.dosageForm, product.row.size, product.row.strength]))
      .sort((a, b) => b.score - a.score);
    // Don't choose unrelated variants from a schema graph when the available
    // identity matches several equally well, or use the site's generic cover.
    if (!matches.length || matches[1]?.score === matches[0].score) return { title: metadata.title, urls: [] };
    for (const image of schemaUrls(matches[0].row.image)) add(image);
    if (products.length === 1 || (identityScore(expected, [metadata.title]) && productVariantMatches(query, [metadata.title]))) {
      galleryImages(safeHtml, add);
    }
    if (candidates.size) return { title: metadata.title, urls: [...candidates] };
    if (products.length !== 1) return { title: metadata.title, urls: [] };
  }
  if (productIntent && (!identityScore(expected, [metadata.title]) || !productVariantMatches(query, [metadata.title]))) return { title: metadata.title, urls: [] };
  if (productIntent && !products.length) galleryImages(safeHtml, add);
  if (!productIntent && !products.length) {
    for (const row of schemas) {
      if (!schemaType(row, ["Article", "NewsArticle", "BlogPosting", "ImageObject"])) continue;
      for (const image of schemaUrls(row.image ?? (schemaType(row, ["ImageObject"]) ? row : undefined))) add(image);
    }
  }
  add(metadata.image);
  for (const tag of safeHtml.matchAll(/<(?:meta|link)\b[^>]{1,3000}>/gi)) {
    const attrs = attributes(tag[0]);
    const property = (attrs.get("property") || attrs.get("name") || "").toLowerCase();
    if (/^(?:og:image(?::(?:url|secure_url))?|twitter:image(?::src)?)$/.test(property) || attrs.get("itemprop") === "image") add(attrs.get("content") || attrs.get("href"));
    if (attrs.get("rel")?.toLowerCase() === "image_src") add(attrs.get("href"));
  }
  const article = /<article\b[^>]*>([\s\S]*?)(?:<\/article\s*>|$)/i.exec(safeHtml)?.[1] ?? "";
  for (const figure of article.matchAll(/<figure\b[^>]*>([\s\S]*?)(?:<\/figure\s*>|$)/gi)) {
    const tag = /<img\b[^>]{1,3000}>/i.exec(figure[1])?.[0];
    if (!tag) continue;
    const attrs = attributes(tag);
    if (["width", "height"].some(key => {
      const dimension = attrs.get(key);
      return dimension && /^\d+$/.test(dimension) && Number(dimension) < 160;
    })) continue;
    if (productIntent && !identityScore(expected, [attrs.get("alt")])) continue;
    add(attrs.get("data-src") || attrs.get("data-lazy-src") || attrs.get("src"));
    if (candidates.size >= 5) break;
  }
  return { title: metadata.title, urls: [...candidates] };
}

function sourceKey(url: URL) {
  const copy = new URL(url);
  for (const parameter of [...copy.searchParams.keys()]) {
    if (/^(?:utm_.+|gclid|fbclid|ref_src)$/i.test(parameter)) copy.searchParams.delete(parameter);
  }
  copy.searchParams.sort();
  copy.pathname = copy.pathname.replace(/\/+$/, "") || "/";
  return copy.href;
}

async function download({ url, source, query }: ImageCandidate, signal: AbortSignal, inspectPage = true): Promise<FoundImage> {
  for (let i = 0; i <= 2; i++) {
    signal.throwIfAborted();
    if (notPhoto(url)) break;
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
      const page = pageImages((await readBytes(response, MAX_SEARCH_BYTES, true)).toString(), url, query ?? "");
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
  const signal = AbortSignal.any([parent, AbortSignal.timeout(PHOTO_BUDGET_MS)]);
  const url = publicUrl(input.url);
  const query = typeof input.query === "string" ? input.query.trim().slice(0, 150) : "";
  if (!url && query.length < 2) return null;
  async function firstImage(candidates: ImageCandidate[], phase = signal) {
    for (const candidate of candidates) {
      if (phase.aborted) break;
      try {
        const candidateSignal = AbortSignal.any([phase, AbortSignal.timeout(6_000)]);
        return await download(candidate, candidateSignal);
      } catch {
        // Continue when a candidate has no verifiable, downloadable image.
      }
    }
    return null;
  }

  if (url) {
    const found = await firstImage([{ url, query, source: { title: "", url: url.href, snippet: "" } }]);
    if (found || signal.aborted || query.length < 2) return found;
  }
  if (!search || signal.aborted || query.length < 2) return null;
  const searchSelected = search;
  const seen = new Set<string>(url ? [sourceKey(url)] : []);
  async function selectedRound(searchQuery: string, phase: AbortSignal, limit: number) {
    if (phase.aborted) return null;
    let result: Awaited<ReturnType<ImageSearch>>;
    try { result = await searchSelected(searchQuery, phase); }
    catch { return null; }
    const sources = Array.isArray(result) ? result : result.sources;
    const canRefine = Array.isArray(result) ? sources.length > 0 : result.status !== "unavailable";
    const candidates: ImageCandidate[] = [];
    for (const source of sources) {
      const page = publicUrl(source.url);
      if (!page || genericCatalog(page, source.title) || notPhoto(page)) continue;
      const key = sourceKey(page);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ url: page, source, query });
      if (candidates.length >= limit) break;
    }
    return { found: await firstImage(candidates, phase), canRefine };
  }
  const first = await selectedRound(query, AbortSignal.any([signal, AbortSignal.timeout(21_000)]), 4);
  if (first?.found || signal.aborted) return first?.found ?? null;
  // Retry a confirmed empty or weak result once, using only the same selected
  // engine. Do not repeat a provider outage or switch providers.
  if (!first?.canRefine) return null;
  const refined = `${query} ${/\p{Script=Cyrillic}/u.test(query) ? "фото крупным планом" : "close-up image"}`;
  return (await selectedRound(refined, signal, 3))?.found ?? null;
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
