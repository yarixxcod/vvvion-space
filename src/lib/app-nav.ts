import { serviceView, type ServiceView } from "./service-view.ts";
import { isSiteHost } from "./site-hosts.ts";

export type AppSearch = {
  place?: CircleTab;
  chat?: string;
  room?: string;
  story?: string;
  lang?: "ru" | "en" | "kk";
  svc?: ServiceView;
  event?: string;
  desktop?: "account";
  s?: string;
};

const ID = /^[A-Za-z0-9_-]{8,80}$/;
const STORY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function storyLinkId(value: unknown): string | undefined {
  return typeof value === "string" && STORY_ID.test(value) ? value.toLowerCase() : undefined;
}
const TABS = ["chat", "feed", "play", "services", "disk", "bank", "shop", "apps", "profile", "admin"] as const;
type CircleTab = (typeof TABS)[number];

function isTab(value: string): value is CircleTab {
  return (TABS as readonly string[]).includes(value);
}

/** Keep only a path on this site. Full URLs are accepted solely for vvvion.space. */
export function parseSitePath(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 500) return null;
  let path = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase();
      if (!isSiteHost(host)) return null;
      path = `${url.pathname}${url.search}`;
    } catch {
      return null;
    }
  }
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/[\s\\]/.test(path) || path.includes("://")) return null;
  return path.slice(0, 300);
}

export function destinationFor(input: string): { to: "/"; search: AppSearch } | null {
  const path = parseSitePath(input);
  if (!path) return null;
  const [bareRaw, query = ""] = path.split("?");
  const bare = bareRaw?.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(query);
  const chat = /^\/chat\/([^/]+)$/.exec(bare);
  if (chat?.[1] && ID.test(decodeURIComponent(chat[1]))) {
    return { to: "/", search: { chat: decodeURIComponent(chat[1]) } };
  }
  const message = /^\/messages\/([^/]+)$/.exec(bare);
  if (message?.[1] && ID.test(decodeURIComponent(message[1]))) {
    return { to: "/", search: { place: "chat", room: decodeURIComponent(message[1]) } };
  }
  const search: AppSearch = {};
  const event = params.get("event") || "";
  if (ID.test(event)) search.event = event;
  if (serviceView(params.get("svc"))) search.svc = serviceView(params.get("svc"));
  if (bare === "/messages" || bare === "/c/messages") return { to: "/", search: { place: "chat" } };
  if (bare === "/disk" || bare === "/c/disk") return { to: "/", search: { place: "disk" } };
  if (bare === "/shop" || bare === "/c/shop") return { to: "/", search: { place: "shop" } };
  const section = /^\/c\/([^/]+)$/.exec(bare);
  if (section?.[1] && isTab(section[1])) {
    return { to: "/", search: { place: section[1], ...(search.svc ? { svc: search.svc } : {}), ...(search.event ? { event: search.event } : {}) } };
  }
  if (bare === "/" || bare === "") {
    if (params.get("desktop") === "account") search.desktop = "account";
    const place = params.get("place") || "";
    if (isTab(place)) search.place = place;
    if (place === "shop" && params.get("s") === "food") search.s = "food";
    const story = place === "chat" && storyLinkId(params.get("story"));
    if (story) search.story = story;
    return { to: "/", search };
  }
  return null;
}

/**
 * URL to put under the circle on a cold load.
 * Null means leave the address alone — a service deep link must survive reload.
 */
export function circleUnderlay(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, "https://vvvion.space");
  } catch {
    return null;
  }
  if (url.searchParams.get("place") === "services" && serviceView(url.searchParams.get("svc"))) return null;
  const current = url.pathname + url.search;
  url.searchParams.delete("place");
  url.searchParams.delete("room");
  url.searchParams.delete("story");
  url.searchParams.delete("svc");
  url.searchParams.delete("event");
  const next = url.pathname + url.search;
  return next === current ? null : next;
}

