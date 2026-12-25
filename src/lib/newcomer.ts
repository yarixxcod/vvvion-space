import { cookieValue } from "./region-routing.ts";
import { androidUserAgent, desktopUserAgent } from "./desktop-shell.ts";

const SESSION = "__Host-grok-auth.session_token";
export const IN_APP = "vvvion_app";

/** Who sees the page about the service on "/": a browser visitor who is neither signed in nor in the middle of a chat. */
export function newcomer(cookie: string | null, ua: string): boolean {
  if (androidUserAgent(ua) || desktopUserAgent(ua)) return false;
  return !cookieValue(cookie, SESSION) && !cookieValue(cookie, IN_APP);
}
