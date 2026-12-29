/**
 * What a page itself shows, without the downloader: photos and albums, which it does not take, and the last try for a video.
 */
import { clipHost, instagramTarget, pkToCode, GRAB_HOSTS, type InstagramTarget } from "./grab-url.ts";
import { publicFetch } from "@/lib/security/net-guard";

const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

function clipFail(_status: number, message: string): never { throw new Error(message); }

function logGrab(host: string, status: number, detail: string) {
  const clean = detail.replace(/Bearer\s+\S+/gi, "Bearer •••").replace(/\s+/g, " ").trim().slice(0, 240);
  console.error("[grab]", host, status, clean);
}

function unescapeUrl(value: string): string {
  return value
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002f/gi, "/")
    .replace(/\\u003d/gi, "=")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&");
}


async function pageText(url: string, ua = DESKTOP): Promise<{ html: string; finalUrl: string }> {
  const res = await publicFetch(
    url,
    { headers: { "user-agent": ua, accept: "text/html,application/xhtml+xml", "accept-language": "ru,en" }, signal: AbortSignal.timeout(12000) },
    { allowHosts: GRAB_HOSTS, hops: 3 },
  );
  if (!res.ok) {
    logGrab("page", res.status, url);
    throw new Error("Страница не открылась");
  }
  return { html: await res.text(), finalUrl: res.url || url };
}

function firstUrl(html: string, patterns: RegExp[]): string | null {
  const decoded = unescapeUrl(html);
  for (const pattern of patterns) {
    const hit = pattern.exec(decoded);
    if (hit?.[1]?.startsWith("http")) return hit[1];
    if (hit?.[0]?.startsWith("http")) return hit[0];
  }
  return null;
}

async function instagram(raw: string): Promise<{ url: string; title: string; referer: string }[]> {
  const target = instagramTarget(raw);
  if (!target) {
    const parts = (() => {
      try {
        return new URL(raw).pathname.split("/").filter(Boolean);
      } catch {
        return [];
      }
    })();
    if (parts.length === 1 && !["p", "reel", "reels", "tv", "stories", "explore", "share", "s", "accounts"].includes(parts[0] || "")) {
      clipFail(400, "Это профиль. Нужна ссылка на сторис, пост или ролик");
    }
    clipFail(400, "Ссылка на Instagram не разобралась");
  }
  const referer = "https://www.instagram.com/";
  const label = target.kind === "post" ? "Фото" : "Сторис";
  if (target.kind === "post") {
    const pages = [
      `https://www.instagram.com/reel/${target.code}/embed/`,
      `https://www.instagram.com/p/${target.code}/embed/captioned/`,
      `https://www.instagram.com/p/${target.code}/embed/`,
    ];
    for (const page of pages) {
      try {
        const { html } = await pageText(page, PHONE);
        const found = mediaFromHtml(html);
        if (!found.length) continue;
        const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.replace(/\s+•\s+Instagram.*/i, "").trim() || label;
        return found.map((url, index) => ({ url, title: found.length > 1 ? `${title} ${index + 1}` : title, referer }));
      } catch {
        /* try the next page */
      }
    }
  }
  const fromApi = await instagramApi(target);
  if (fromApi.urls.length) {
    return fromApi.urls.map((url, index) => ({ url, title: fromApi.urls.length > 1 ? `${label} ${index + 1}` : label, referer }));
  }
  if (target.kind === "story" || target.kind === "stories" || target.kind === "highlight") {
    clipFail(
      fromApi.missing ? 502 : 503,
      fromApi.missing
        ? "Сторис уже нет или она закрыта"
        : "Instagram не отдал сторис. Ссылка может быть живой — попробуйте ещё раз через минуту",
    );
  }
  clipFail(502, "По этой ссылке ничего не нашлось");
}

type IgItem = {
  video_versions?: { url?: string }[];
  image_versions2?: { candidates?: { url?: string; width?: number }[] };
  carousel_media?: IgItem[];
  items?: IgItem[];
};

function mediaFromHtml(html: string): string[] {
  const decoded = unescapeUrl(html);
  const videos: string[] = [];
  const images: string[] = [];
  const take = (bucket: string[], value: string | undefined) => {
    if (!value?.startsWith("http") || bucket.includes(value)) return;
    if (/profile_pic|s150x150|s320x320|s44x44/.test(value)) return;
    bucket.push(value);
  };
  for (const hit of decoded.matchAll(/"video_url":"(https:[^"]+)"/g)) take(videos, hit[1]);
  for (const hit of decoded.matchAll(/property="og:video(?::secure_url)?" content="(https:[^"]+)"/g)) take(videos, hit[1]);
  for (const hit of decoded.matchAll(/<video[^>]+src="(https:[^"]+)"/g)) take(videos, hit[1]);
  for (const hit of decoded.matchAll(/(https:\/\/[^"'\\\s]*cdninstagram\.com[^"'\\\s]+\.mp4[^"'\\\s]*)/g)) take(videos, hit[1]);
  for (const hit of decoded.matchAll(/"display_url":"(https:[^"]+)"/g)) take(images, hit[1]);
  for (const hit of decoded.matchAll(/"display_src":"(https:[^"]+)"/g)) take(images, hit[1]);
  for (const hit of decoded.matchAll(/property="og:image" content="(https:[^"]+)"/g)) take(images, hit[1]);
  for (const hit of decoded.matchAll(/<img[^>]+src="(https:\/\/[^"]*cdninstagram\.com[^"]+)"/g)) take(images, hit[1]);
  return [...videos, ...images.filter((url) => !videos.includes(url))].slice(0, 8);
}

function urlsOfItem(item: IgItem): string[] {
  if (item.carousel_media?.length) return item.carousel_media.flatMap(urlsOfItem);
  if (item.items?.length) return item.items.flatMap(urlsOfItem);
  const video = item.video_versions?.find((row) => row.url?.startsWith("http"))?.url;
  if (video) return [video];
  const images = [...(item.image_versions2?.candidates ?? [])].filter((row) => row.url?.startsWith("http"));
  images.sort((a, b) => (b.width || 0) - (a.width || 0));
  return images[0]?.url ? [images[0].url] : [];
}

function itemsOf(data: unknown): string[] {
  if (!data || typeof data !== "object") return [];
  const raw = data as { items?: IgItem[]; reels?: Record<string, IgItem>; reels_media?: IgItem[] };
  const items: IgItem[] = [];
  if (Array.isArray(raw.items)) items.push(...raw.items);
  if (Array.isArray(raw.reels_media)) items.push(...raw.reels_media);
  if (raw.reels && typeof raw.reels === "object") items.push(...Object.values(raw.reels));
  const urls = items.flatMap(urlsOfItem).filter((url, index, all) => all.indexOf(url) === index);
  return urls.slice(0, 8);
}

async function igGet(url: string): Promise<{ status: number; data: unknown | null }> {
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": DESKTOP,
        accept: "*/*",
        "x-ig-app-id": "936619743392459",
        "x-asbd-id": "359341",
        "x-ig-www-claim": "0",
        origin: "https://www.instagram.com",
        referer: "https://www.instagram.com/",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    logGrab("instagram", res.status, url.slice(0, 140));
    if (res.status >= 300 && res.status < 400) return { status: 401, data: null };
    if (!res.ok) return { status: res.status, data: null };
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return { status: 401, data: null };
    return { status: 200, data };
  } catch {
    return { status: 0, data: null };
  }
}

function apiHosts(path: string) {
  return [`https://www.instagram.com/api/v1${path}`, `https://i.instagram.com/api/v1${path}`];
}

function looksLikeMedia(data: unknown) {
  if (!data || typeof data !== "object") return false;
  const raw = data as Record<string, unknown>;
  if (Array.isArray(raw.items) || Array.isArray(raw.reels_media)) return true;
  if (raw.reels && typeof raw.reels === "object") return true;
  return "image_versions2" in raw || "video_versions" in raw || "carousel_media" in raw;
}

async function firstMedia(paths: string[]): Promise<{ urls: string[]; missing: boolean }> {
  let sawOk = false;
  let sawBlock = false;
  for (const path of paths) {
    for (const url of apiHosts(path)) {
      const hit = await igGet(url);
      const urls = itemsOf(hit.data);
      if (urls.length) return { urls, missing: false };
      if (hit.status === 200 && looksLikeMedia(hit.data)) {
        sawOk = true;
        break;
      }
      if (hit.status === 404) {
        sawOk = true;
        break;
      }
      sawBlock = true;
    }
  }
  return { urls: [], missing: sawOk && !sawBlock };
}

async function instagramApi(target: InstagramTarget): Promise<{ urls: string[]; missing: boolean }> {
  if (target.kind === "post") return firstMedia([`/media/shortcode/${target.code}/info/`]);
  if (target.kind === "story") {
    const code = pkToCode(target.id);
    const paths = [`/media/${target.id}/info/`];
    if (code) paths.push(`/media/shortcode/${code}/info/`);
    return firstMedia(paths);
  }
  if (target.kind === "highlight") {
    return firstMedia([`/feed/reels_media/?reel_ids=${encodeURIComponent(`highlight:${target.id}`)}`]);
  }
  const profile = await igGet(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(target.user)}`);
  const userId = profile.data && typeof profile.data === "object" ? (profile.data as { data?: { user?: { id?: string } } }).data?.user?.id : "";
  if (!userId || !/^\d{3,}$/.test(userId)) return { urls: [], missing: profile.status === 404 };
  return firstMedia([`/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`]);
}

async function tiktok(raw: string): Promise<{ url: string; title: string; referer: string }> {
  const { html, finalUrl } = await pageText(raw, PHONE);
  const url = firstUrl(html, [
    /"downloadAddr":"(https:[^"]+)"/,
    /"playAddr":"(https:[^"]+)"/,
    /"download_addr":\{[^}]{0,400}"url_list":\["(https:[^"]+)"/,
    /"play_addr":\{[^}]{0,400}"url_list":\["(https:[^"]+)"/,
    /(https:\/\/[^"'\\\s]*tiktokcdn[^"'\\\s]+)/,
    /(https:\/\/[^"'\\\s]+\/video\/tos\/[^"'\\\s]+)/,
  ]);
  if (!url) clipFail(502, "По этой ссылке ролик не открылся");
  const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.replace(/\s+\|\s+TikTok.*/, "").trim() || "Ролик";
  return { url, title, referer: finalUrl };
}

async function pinterest(raw: string): Promise<{ url: string; title: string; referer: string }> {
  const { html, finalUrl } = await pageText(raw);
  const url = firstUrl(html, [
    /(https:\/\/v\.pinimg\.com\/videos\/[^"'\\\s]+)/,
    /"url":"(https:[^"]*v\.pinimg\.com[^"]*\/videos\/[^"]+)"/,
    /"V_(?:720P|EXP7|HLSV4)":\{"url":"(https:[^"]+)"/,
    /property="og:video(?::secure_url)?" content="(https:[^"]+)"/,
    /property="og:image" content="(https:[^"]+)"/,
    /(https:\/\/i\.pinimg\.com\/[^"'\\\s]+\.(?:jpe?g|png|webp)[^"'\\\s]*)/,
  ]);
  if (!url || (!url.includes("/videos/") && !/\.mp4(?:\?|$)/i.test(url) && !/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(url) && !url.includes("pinimg.com"))) {
    clipFail(502, "По этой ссылке ничего не нашлось");
  }
  const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() || "Файл";
  return { url: unescapeUrl(url), title, referer: finalUrl };
}

function vkIds(raw: string): { oid: string; id: string } | null {
  const hit = /(?:video|clip|z=video)(-?\d+)_(\d+)/.exec(raw);
  if (!hit?.[1] || !hit[2]) return null;
  return { oid: hit[1], id: hit[2] };
}

async function vk(raw: string): Promise<{ url: string; title: string; referer: string }> {
  const ids = vkIds(raw);
  const pages = [
    ids ? `https://vk.com/video_ext.php?oid=${ids.oid}&id=${ids.id}&hd=2` : "",
    raw.includes("vk.com") || raw.includes("vk.ru") || raw.includes("vkvideo.ru") ? raw.replace(/^https:\/\/(?:www\.)?(?:vk\.com|vk\.ru|vkvideo\.ru)/, "https://m.vk.com") : "",
    raw,
  ].filter(Boolean);
  for (const page of pages) {
    try {
      const phone = page.includes("video_ext") || page.includes("m.vk.com");
      const { html, finalUrl } = await pageText(page, phone ? PHONE : DESKTOP);
      const url = firstUrl(html, [
        /"url720":"(https:[^"]+)"/,
        /"url480":"(https:[^"]+)"/,
        /"url360":"(https:[^"]+)"/,
        /"url240":"(https:[^"]+)"/,
        /<source[^>]+src="(https:[^"]+)"/,
        /"(https:\/\/[^"]+\.mp4[^"]*)"/,
      ]);
      if (!url || url.includes("video_ext.php")) continue;
      const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() || "Ролик";
      return { url, title, referer: finalUrl };
    } catch {
      /* try the next page */
    }
  }
  clipFail(502, "По этой ссылке ничего не нашлось");
}

export type PageFile = { url: string; title: string; referer: string };

const list = (urls: (string | undefined)[], title: string, referer: string): PageFile[] => {
  const own = [...new Set(urls.filter((url): url is string => Boolean(url?.startsWith("https://"))))].slice(0, 12);
  return own.map((url, index) => ({ url, title: own.length > 1 ? `${title} ${index + 1}` : title, referer }));
};
async function json<T>(url: string, host: string): Promise<T | null> {
  const res = await publicFetch(url, { headers: { "user-agent": DESKTOP, accept: "application/json" }, signal: AbortSignal.timeout(12_000) }, { allowHosts: [host], hops: 1 }).catch(() => null);
  return res?.ok ? await res.json().catch(() => null) as T | null : null;
}
async function xPhotos(raw: string): Promise<PageFile[]> {
  const id = /\/status(?:es)?\/(\d{5,25})/.exec(raw)?.[1];
  if (!id) return [];
  const post = await json<{ text?: string; mediaDetails?: { type?: string; media_url_https?: string }[] }>(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=ru&token=a`, "cdn.syndication.twimg.com");
  return list((post?.mediaDetails ?? []).filter((one) => one.type === "photo").map((one) => one.media_url_https && `${one.media_url_https}?name=orig`), "Фото", raw);
}
async function blueskyPhotos(raw: string): Promise<PageFile[]> {
  const hit = /\/profile\/([\w.:-]{3,120})\/post\/(\w{5,30})/.exec(raw);
  if (!hit) return [];
  type Embed = { images?: { fullsize?: string }[]; media?: Embed };
  const data = await json<{ thread?: { post?: { embed?: Embed } } }>(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?depth=0&uri=${encodeURIComponent(`at://${hit[1]}/app.bsky.feed.post/${hit[2]}`)}`, "public.api.bsky.app");
  const embed = data?.thread?.post?.embed;
  return list([...(embed?.images ?? []), ...(embed?.media?.images ?? [])].map((one) => one.fullsize), "Фото", raw);
}
async function telegram(raw: string): Promise<PageFile[]> {
  const url = new URL(raw);
  url.pathname = url.pathname.replace(/^\/s\//, "/");
  url.search = "?embed=1&mode=tme";
  const { html } = await pageText(url.toString());
  const photos = [...html.matchAll(/tgme_widget_message_photo_wrap[^>]*background-image:url\('(https:[^']+)'\)/g)].map((hit) => hit[1]);
  const videos = [...html.matchAll(/<video[^>]+src="(https:[^"]+)"/g)].map((hit) => hit[1]);
  return list([...videos, ...photos], "Telegram", raw);
}
/** TikTok albums and any page that shows its picture to other sites. */
async function openGraph(raw: string): Promise<PageFile[]> {
  const { html, finalUrl } = await pageText(raw, clipHost(raw) === "tiktok" ? PHONE : DESKTOP);
  const text = unescapeUrl(html), album = [...text.matchAll(/"imageURL":\{"urlList":\["(https:[^"]+)"/g)].map((hit) => hit[1]);
  const meta = (name: string) => new RegExp(`<meta[^>]+(?:property|name)="${name}"[^>]+content="(https:[^"]+)"`, "i").exec(html)?.[1]?.replaceAll("&amp;", "&");
  const title = /<meta[^>]+property="og:title"[^>]+content="([^"]{1,200})"/i.exec(html)?.[1]?.trim() || "Файл";
  return list(album.length ? album : [meta("og:video:secure_url") ?? meta("og:video") ?? meta("og:image")], title, finalUrl);
}

export async function pageFiles(raw: string): Promise<PageFile[]> {
  const host = clipHost(raw);
  if (host === "instagram") return instagram(raw);
  if (host === "pinterest") return [await pinterest(raw)];
  if (host === "x") return xPhotos(raw);
  if (host === "bluesky") return blueskyPhotos(raw);
  if (host === "telegram") return telegram(raw);
  if (host === "tiktok") { const album = await openGraph(raw); return album.length > 1 ? album : [await tiktok(raw)]; }
  if (host === "vk") { try { return [await vk(raw)]; } catch { return openGraph(raw); } }
  return host === "youtube" ? [] : openGraph(raw);
}
/** A short link opens to the page it leads to; it may lead only to another page of these sites. */
export async function longLink(raw: string): Promise<string> {
  if (!/^https:\/\/(?:www\.)?(?:pin\.it|vk\.cc|t\.co|redd\.it|lnkd\.in|flic\.kr|ig\.me)\//i.test(raw)) return raw;
  let now = raw;
  for (let step = 0; step < 5; step += 1) {
    const res = await publicFetch(now, { headers: { "user-agent": PHONE, accept: "text/html" }, signal: AbortSignal.timeout(12_000) }, { allowHosts: GRAB_HOSTS, hops: 0 });
    await res.body?.cancel().catch(() => undefined);
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) break;
    const url = new URL(next, now);
    url.protocol = "https:";
    if (!clipHost(url.toString())) break;
    now = url.toString();
  }
  return now;
}
