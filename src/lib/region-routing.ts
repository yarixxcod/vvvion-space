import { androidUserAgent, desktopUserAgent } from "./desktop-shell.ts";
import { MAIN_HOST, siteHost } from "./site-hosts.ts";

export const REGION_COOKIE = "__Host-vvvion_region";

export function regionChoice(value: string | null | undefined) {
  return value === "main" || value === "mirror" || value === "auto" ? value : undefined;
}

export function cookieValue(cookie: string | null, name: string): string | undefined {
  return cookie?.split(";").map((entry) => entry.trim()).find((entry) =>
    entry.startsWith(name + "="),
  )?.slice(name.length + 1);
}

export function regionalDocument(method: string, headers: Headers, url: URL): boolean {
  const ua = headers.get("user-agent") || "";
  if (method !== "GET" || headers.get("sec-fetch-mode") !== "navigate" ||
      headers.get("sec-fetch-dest") !== "document" || !headers.get("accept")?.includes("text/html") ||
      !ua.startsWith("Mozilla/") || /bot\b|crawler|spider|slurp|preview|facebookexternalhit|headless/i.test(ua) ||
      androidUserAgent(ua) || desktopUserAgent(ua) || headers.has("upgrade") || headers.has("range") ||
      /prefetch|prerender/i.test((headers.get("sec-purpose") || "") + " " + (headers.get("purpose") || ""))) {
    return false;
  }
  // Only first-party document routes. Payment returns, callbacks, files,
  // workers, shared capability links and server functions stay on their host.
  if (!/^\/(?:|(?:about|login|updates|disk)\/?|(?:c|chat|messages)\/[A-Za-z0-9_-]+\/?)$/.test(url.pathname)) return false;
  const keys = new Set(["place", "lang", "chat", "room", "new", "s", "book", "view", "svc", "event", "region"]);
  return [...url.searchParams].every(([key, value]) => keys.has(key) && /^[A-Za-z0-9_-]{0,128}$/.test(value));
}

export function directMainHost(host: string): boolean {
  return siteHost(host) === MAIN_HOST || siteHost(host) === "www.vvvion.space";
}
