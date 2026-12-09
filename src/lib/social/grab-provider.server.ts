import { isIP } from "node:net";
import { isBlockedHost, publicFetch } from "../security/net-guard.ts";
import { youtubeId, type GrabMode } from "./grab-options.ts";

export type GrabProviderConfig = { origin: string; key: string };
type ProviderFetcher = typeof publicFetch;
const RESPONSE_LIMIT = 32 * 1024;
const NOT_CONFIGURED = "Скачивание с YouTube не подключено. Свои ролики можно сохранить через YouTube Studio.";
const UNAVAILABLE = "Сервис скачивания YouTube сейчас недоступен. Попробуйте позже.";

export function grabProviderConfig(env = process.env): GrabProviderConfig | null {
  const value = env.VVVION_GRAB_COBALT_URL?.trim();
  const key = env.VVVION_GRAB_COBALT_API_KEY?.trim();
  if (!value || !key || !/^[a-zA-Z0-9._~+/=-]{1,512}$/.test(key)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        url.search || url.hash || url.pathname !== "/" || isIP(url.hostname) ||
        !url.hostname.includes(".") || url.hostname.endsWith(".") || isBlockedHost(url.hostname)) return null;
    return { origin: url.origin, key };
  } catch {
    return null;
  }
}

async function boundedJson(res: Response): Promise<unknown> {
  if (!res.ok || !res.body || !/^application\/json(?:\s*;|$)/i.test(res.headers.get("content-type") || "") ||
      Number(res.headers.get("content-length") || "0") > RESPONSE_LIMIT) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(UNAVAILABLE);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return JSON.parse(text + decoder.decode());
      size += chunk.value.byteLength;
      if (size > RESPONSE_LIMIT) throw new Error(UNAVAILABLE);
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function resolveYoutubeWithProvider(
  raw: string,
  mode: GrabMode,
  signal?: AbortSignal,
  config = grabProviderConfig(),
  fetcher: ProviderFetcher = publicFetch,
): Promise<{ url: string; title: string; referer: string; providerHost: string }> {
  signal?.throwIfAborted();
  if (!config) throw new Error(NOT_CONFIGURED);
  const id = youtubeId(raw);
  if (!id) throw new Error("Нужна ссылка на ролик YouTube");
  const deadline = AbortSignal.timeout(15_000);
  const providerSignal = signal ? AbortSignal.any([deadline, signal]) : deadline;
  try {
    const host = new URL(config.origin).hostname;
    const res = await fetcher(config.origin + "/", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", authorization: `Api-Key ${config.key}` },
      body: JSON.stringify({
        url: `https://www.youtube.com/watch?v=${id}`,
        downloadMode: mode === "audio" ? "audio" : "auto",
        videoQuality: mode === "small" ? "360" : "720",
        audioFormat: "mp3",
        alwaysProxy: true,
      }),
      signal: providerSignal,
    }, { hops: 0, allowHosts: [host], timeoutMs: 15_000 });
    const payload = await boundedJson(res) as { status?: unknown; url?: unknown; filename?: unknown } | null;
    if (!payload || payload.status !== "tunnel" || typeof payload.url !== "string" || payload.url.length > 4096) {
      throw new Error(UNAVAILABLE);
    }
    const media = new URL(payload.url);
    if (media.origin !== config.origin || media.username || media.password ||
        media.pathname !== "/tunnel" || media.hash) throw new Error(UNAVAILABLE);
    const title = typeof payload.filename === "string"
      ? payload.filename.slice(0, 160).replace(/\.[a-z0-9]{1,6}$/i, "")
      : "YouTube";
    return { url: media.href, title, referer: config.origin + "/", providerHost: host };
  } catch {
    signal?.throwIfAborted();
    // Do not disclose API credentials, signed download URLs or upstream response bodies.
    throw new Error(UNAVAILABLE);
  }
}
