import type { Source } from "@/lib/ai/types";
import { previewMetadata } from "@/lib/link-preview-meta";
import { publicFetch } from "@/lib/security/net-guard";

const MAX_IMAGE_BYTES = 4_000_000;
const MAX_SEARCH_BYTES = 220_000;
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const COMMONS_IMAGES = new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]);
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export const webImageTool = {
  type: "function" as const,
  function: {
    name: "send_web_image",
    description: "Find an existing image on Wikimedia Commons or use a public HTTPS image or source page URL. Attach the image and its source to the chat. Choose a precise query or a direct image URL.",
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

type ImageCandidate = { url: URL; source: Source; commons?: boolean };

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
    const url = publicUrl(info.thumburl ?? info.url);
    const source = publicUrl(info.descriptionurl);
    if (!url || !COMMONS_IMAGES.has(url.hostname) || source?.hostname !== "commons.wikimedia.org") return [];
    return [{ url, source: { title: page.title?.replace(/^File:/, "").slice(0, 140) || "Wikimedia Commons", url: source.href, snippet: "" }, commons: true }];
  }).slice(0, 3);
}

async function download({ url, source, commons }: ImageCandidate, signal: AbortSignal, inspectPage = !commons): Promise<{ dataUrl: string; source: Source }> {
  for (let i = 0; i <= 2; i++) {
    signal.throwIfAborted();
    const init = {
      signal, redirect: "manual" as const,
      headers: { accept: [...IMAGE_TYPES, ...(inspectPage ? ["text/html;q=0.6"] : [])].join(", "), "user-agent": "VVVionSpace/3.0 (https://vvvion.space/about)" },
    };
    const response = commons
      ? await fetch(url, init)
      : await publicFetch(url.href, init, { hops: 0, timeoutMs: 5_000, ipv4Only: true });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      const next = location && publicUrl(new URL(location, url).href);
      if (!next || (commons && !COMMONS_IMAGES.has(next.hostname))) break;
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
  if (input.url != null && !url) return null;
  if (!url && query.length < 2) return null;
  const candidates: ImageCandidate[] = url ? [{ url, source: { title: url.hostname, url: url.href, snippet: "" } }] : await searchImages(query, signal);
  for (const candidate of candidates) {
    if (signal.aborted) break;
    try {
      return await download(candidate, signal);
    } catch {
      // Try the next search result when an origin cannot deliver its image.
    }
  }
  return null;
}
