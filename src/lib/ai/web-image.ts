import type { Source } from "@/lib/ai/types";
import { previewMetadata } from "@/lib/link-preview-meta";
import { publicFetch } from "@/lib/security/net-guard";

const MAX_IMAGE_BYTES = 4_000_000;
const MAX_SEARCH_BYTES = 220_000;
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const MEME_IMAGES = new Set(["imgflip.com", "i.imgflip.com"]);
const COMMONS_IMAGES = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export const webImageTool = {
  type: "function" as const,
  function: {
    name: "send_web_image",
    description: "Find an existing photo on Wikimedia Commons, a reaction meme on Imgflip, or use a public HTTPS image or source page URL. Attach the image and its source to the chat. Choose a precise query or a direct image URL.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, url: { type: "string" } },
      additionalProperties: false,
    },
  },
};

async function readBytes(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Пустой ответ");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (!response.ok || Number(response.headers.get("content-length")) > limit) throw new Error("Не удалось загрузить файл");
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error("Файл слишком большой");
      chunks.push(value);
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
type ImageCandidate = { url: URL; source: Source; imageHosts?: ReadonlySet<string> };

const MEME_WORD = /\b(?:memes?|reaction|facepalm)\b|(?:^|[^\p{L}])(?:мем[а-яё]*|реакци[а-яё]+)(?!\p{L})/iu;
const COMPUTER_WORD = /\b(?:monitor|computer|pc|screen|display|hdmi)\b|(?:^|[^\p{L}])(?:монитор|компьютер|экран|дисплей)[а-яё]*/iu;
const MEME_STOP = new Set(["meme", "memes", "reaction", "template", "funny", "the", "and", "for", "about", "with"]);

function memeWords(value: string) {
  return value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 3 && !MEME_STOP.has(word));
}

async function searchMemes(query: string, signal: AbortSignal): Promise<ImageCandidate[]> {
  if (COMPUTER_WORD.test(query)) {
    return [{
      url: new URL("https://imgflip.com/s/meme/Computer-Guy-Facepalm.jpg"),
      source: { title: "Computer Guy Facepalm · Imgflip", url: "https://imgflip.com/memetemplate/Computer-Guy-Facepalm", snippet: "" },
      imageHosts: MEME_IMAGES,
    }];
  }

  if (/\bsuccess (?:kid|baby)\b|\b(?:victory|winner|winning|win)\b|(?:^|[^\p{L}])(?:побед[а-яё]*|выигр[а-яё]*)(?!\p{L})/iu.test(query)) {
    return [{
      url: new URL("https://i.imgflip.com/1bhk.jpg"),
      source: { title: "Success Kid · Imgflip", url: "https://imgflip.com/memetemplate/Success-Kid", snippet: "" },
      imageHosts: MEME_IMAGES,
    }];
  }

  const terms = new Set(memeWords(query));
  if (!terms.size) return [];
  const response = await fetch("https://api.imgflip.com/get_memes", { signal, redirect: "error" });
  const body = JSON.parse((await readBytes(response, MAX_SEARCH_BYTES)).toString()) as {
    data?: { memes?: Array<{ id?: string; name?: string; url?: string }> };
  };
  return (body.data?.memes ?? []).flatMap((meme) => {
    const url = publicUrl(meme.url);
    if (!url || !MEME_IMAGES.has(url.hostname) || !meme.name || !/^\d+$/.test(meme.id ?? "")) return [];
    const words = memeWords(meme.name);
    const score = words.filter(word => terms.has(word)).length;
    if (score < 2 && !(terms.size === 1 && words.length === 1 && score === 1)) return [];
    return [{
      score, url, imageHosts: MEME_IMAGES,
      source: { title: meme.name.slice(0, 130) + " · Imgflip", url: `https://imgflip.com/memetemplate/${meme.id}`, snippet: "" },
    }];
  }).sort((a, b) => b.score - a.score).slice(0, 2);
}

async function searchImages(query: string, signal: AbortSignal): Promise<ImageCandidate[]> {
  const endpoint = new URL(COMMONS);
  endpoint.search = new URLSearchParams({
    action: "query", format: "json", formatversion: "2", generator: "search",
    gsrsearch: query, gsrnamespace: "6", gsrlimit: "5", prop: "imageinfo",
    iiprop: "url|mime", iiurlwidth: "960",
  }).toString();
  const response = await fetch(endpoint, {
    signal, redirect: "error",
    headers: { accept: "application/json", "user-agent": "VVVionSpace/3.0 (https://vvvion.space/about)" },
  });
  const body = JSON.parse((await readBytes(response, MAX_SEARCH_BYTES)).toString()) as {
    query?: { pages?: Array<{ index?: number; title?: string; imageinfo?: Array<{
      url?: string; thumburl?: string; descriptionurl?: string; mime?: string;
    }> }> };
  };
  return (body.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info || !IMAGE_TYPES.includes(info.mime ?? "")) return [];
    const source = publicUrl(info.descriptionurl);
    if (source?.hostname !== "commons.wikimedia.org") return [];
    const urls = [...new Set([info.thumburl, info.url])];
    return urls.flatMap((raw) => {
      const url = publicUrl(raw);
      if (!url || !COMMONS_IMAGES.has(url.hostname)) return [];
      return [{ url, source: { title: page.title?.replace(/^File:/, "").slice(0, 140) || "Wikimedia Commons", url: source.href, snippet: "" }, imageHosts: COMMONS_IMAGES }];
    });
  }).slice(0, 3);
}

async function download({ url, source, imageHosts }: ImageCandidate, signal: AbortSignal, inspectPage = !imageHosts): Promise<FoundImage> {
  for (let i = 0; i <= 2; i++) {
    signal.throwIfAborted();
    const init = {
      signal, redirect: "manual" as const,
      headers: { accept: [...IMAGE_TYPES, ...(inspectPage ? ["text/html;q=0.6"] : [])].join(", "), "user-agent": "VVVionSpace/3.0 (https://vvvion.space/about)" },
    };
    const response = imageHosts
      ? await fetch(url, init)
      : await publicFetch(url.href, init, { hops: 0, timeoutMs: 5_000, ipv4Only: true });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      const next = location && publicUrl(new URL(location, url).href);
      if (!next || (imageHosts && !imageHosts.has(next.hostname))) break;
      url = next;
      continue;
    }
    const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (inspectPage && mime === "text/html") {
      const metadata = previewMetadata((await readBytes(response, MAX_SEARCH_BYTES)).toString(), url.href);
      const image = publicUrl(metadata.image);
      if (!image) break;
      return download({ url: image, source: { title: metadata.title, url: url.href, snippet: "" } }, signal, false);
    }
    if (!IMAGE_TYPES.includes(mime)) {
      await response.body?.cancel().catch(() => undefined);
      break;
    }
    const bytes = await readBytes(response, MAX_IMAGE_BYTES);
    if (matchesImage(mime, bytes)) return { dataUrl: `data:${mime};base64,${bytes.toString("base64")}`, source };
    break;
  }
  throw new Error("Изображение недоступно");
}

export async function findWebImage(input: Record<string, unknown>, parent: AbortSignal) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(12_000)]);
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
    const found = await firstImage([{ url, source: { title: url.hostname, url: url.href, snippet: "" } }]);
    if (found || signal.aborted || query.length < 2) return found;
  }
  if (MEME_WORD.test(query)) {
    const sourceSignal = AbortSignal.any([signal, AbortSignal.timeout(5_000)]);
    const found = await firstImage(await searchMemes(query, sourceSignal).catch(() => []));
    if (found || signal.aborted) return found;
  }
  if (signal.aborted) return null;
  return firstImage(await searchImages(query, signal).catch(() => []));
}


export function createWebImageAttachment({ signal, attached, attach }: {
  signal: AbortSignal;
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
      const found = await findWebImage({ query, url }, signal);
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
