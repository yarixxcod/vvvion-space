import { parseSitePath } from "./app-nav.ts";
import { androidUserAgent } from "./desktop-shell.ts";

export const ANDROID_SHELL_UA_SOURCE = "(?:^|\\s)VVVionShell/1(?=\\s|$)";
const marker = new RegExp(ANDROID_SHELL_UA_SOURCE, "u");

export function androidShellFrom(ua: string): boolean {
  return androidUserAgent(ua) && marker.test(ua);
}

export function androidShellPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 300) return null;
  const path = parseSitePath(value);
  if (!path) return null;
  const url = new URL(path, "https://vvvion.space");
  if (url.origin !== "https://vvvion.space") return null;
  try {
    const decoded = decodeURIComponent(url.pathname);
    if (/^\/(?:api|v1)(?:\/|$)/i.test(decoded) || /^\/\/|[\\\s]/u.test(decoded) || [...decoded].some((ch) => ch.charCodeAt(0) < 32)) return null;
  } catch {
    return null;
  }
  return url.pathname + url.search + url.hash;
}

export function notifyAndroidRoute(
  bridge: { routeChanged?: (path: string, title: string) => void } | undefined,
  path: string,
  title: string,
): boolean {
  try {
    if (!bridge?.routeChanged) return false;
    bridge.routeChanged(path, title);
    return true;
  } catch {
    return false;
  }
}
