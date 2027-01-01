import { isIP } from "node:net";

export const MOBILE_BACKEND_HOST = "backend.vvvion.space";
export const MOBILE_BACKEND_ORIGIN = "https://" + MOBILE_BACKEND_HOST;

export function isBackendHost(value: string | null | undefined) {
  return value?.toLowerCase().replace(/\.$/, "").replace(/:\d+$/, "").replace(/\.$/, "") === MOBILE_BACKEND_HOST;
}

export function isBackendRequest(request: Request) {
  return isBackendHost(new URL(request.url).hostname) || isBackendHost(request.headers.get("host"));
}

function socketOf(request: Request) {
  const incoming = request as Request & { runtime?: { node?: { req?: {
    socket?: { remoteAddress?: string; encrypted?: boolean }
  } } } };
  return incoming.runtime?.node?.req?.socket;
}

export function trustedMobileTlsProxy(request: Request) {
  // Srvx provides the actual socket independently of spoofable HTTP headers.
  const normalize = (ip: string) => ip.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  const peer = normalize(socketOf(request)?.remoteAddress ?? "");
  return peer === "127.0.0.1" || peer === "::1" ||
    Boolean(isIP(peer) && (process.env.CONNECT_TLS_PROXY_IPS ?? "").split(",").map(normalize).includes(peer));
}

export function secureBackendTransport(request: Request) {
  return secureFirstPartyTransport(request, MOBILE_BACKEND_HOST);
}

/** Validate the real host and TLS (including the configured Caddy peer). */
export function secureFirstPartyTransport(request: Request, expectedHost: string) {
  const url = new URL(request.url);
  const forwarded = request.headers.get("x-forwarded-proto");
  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host");
  // Neither a header-only alias nor a non-standard port is allowed to select
  // the mobile transport. Caddy preserves the real, public backend hostname.
  if (url.host !== expectedHost ||
    (host !== null && host.toLowerCase() !== expectedHost) ||
    (forwardedHost !== null && forwardedHost.toLowerCase() !== expectedHost) ||
    (forwarded !== null && forwarded !== "https")) return false;
  for (const name of request.headers.keys()) if (name.startsWith("x-vvvion-mirror-")) return false;
  const socket = socketOf(request);
  const localTls = url.origin === "https://" + expectedHost && (!socket || socket.encrypted === true);
  return localTls || (forwarded === "https" &&
    (url.protocol === "http:" || url.protocol === "https:") && trustedMobileTlsProxy(request));
}

export const MOBILE_READ_PATHS = new Set([
  "/account", "/ai/settings", "/apikeys", "/apps/widgets", "/article", "/bank", "/calendar", "/calls", "/config", "/disk", "/feed", "/grab", "/leisure", "/login", "/me", "/models", "/music", "/pet",
  "/play/books", "/projects", "/search", "/services", "/shop", "/storage", "/studio", "/studio/file", "/support", "/sync", "/voice", "/connect/desk",
  "/ai/chat", "/ai/chats", "/ai/options", "/ai/task", "/circle/file", "/circle/find", "/circle/link", "/circle/peek", "/circle/room", "/circle/rooms", "/circle/shelf", "/circle/stickers", "/circle/stories", "/circle/story", "/circle/wall",
]);
export const MOBILE_WRITE_PATHS = new Set(["/account", "/ai/act", "/ai/settings", "/apikeys", "/grab", "/avatar", "/bank", "/calendar", "/calls", "/chat", "/chat/stop", "/circle/act", "/circle/ask", "/circle/sticker", "/circle/stories", "/circle/upload", "/circle/wall", "/connect/config", "/crash", "/connect/desk", "/connect/usage", "/leisure", "/login", "/music", "/pet", "/projects", "/reply", "/services", "/shop", "/storage", "/storage/upload", "/studio", "/support", "/voice"]);
const PREFIX = "/api/mobile/v1";
const UUID_PATH = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const BOOK_COVER = new RegExp(`^/play/books/${UUID_PATH}/cover$`);
const FEED_WRITE = new RegExp(`^/feed/${UUID_PATH}/(?:comments|like)$`);

export function backendRouteAllowed(path: string, method: string) {
  if (!path.startsWith(PREFIX + "/")) return false;
  const route = path.slice(PREFIX.length);
  if (method === "GET" || method === "HEAD") {
    return MOBILE_READ_PATHS.has(route) ||
      BOOK_COVER.test(route) ||
      (method === "GET" && (route === "/connect/status" || route === "/circle/stream" || route === "/notices"));
  }
  return method === "POST" && (MOBILE_WRITE_PATHS.has(route) ||
    FEED_WRITE.test(route));
}
