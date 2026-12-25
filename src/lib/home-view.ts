import { createIsomorphicFn } from "@tanstack/react-start";
import { cookieValue } from "./region-routing";
import { androidUserAgent, desktopUserAgent } from "./desktop-shell";

const SESSION = "__Host-grok-auth.session_token";
const IN_APP = "vvvion_app";

/** Who sees the page about the service on "/": a browser visitor who is neither signed in nor in the middle of a chat. */
export function newcomer(cookie: string | null, ua: string): boolean {
  if (androidUserAgent(ua) || desktopUserAgent(ua)) return false;
  return !cookieValue(cookie, SESSION) && !cookieValue(cookie, IN_APP);
}

export const isNewcomer = createIsomorphicFn()
  .server(async () => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { headers } = getRequest();
    return newcomer(headers.get("cookie"), headers.get("user-agent") || "");
  })
  // The session cookie is invisible here; the page itself checks the account.
  .client(async () => newcomer(document.cookie, navigator.userAgent));

let opened = false;
export const appOpened = () => opened;

/** Once the chat is open, "/" stays the chat: in this tab, and for half an hour after a reload. */
export function keepApp() {
  opened = true;
  const mark = () => {
    try { document.cookie = `${IN_APP}=1; Path=/; Max-Age=1800; SameSite=Lax`; } catch { /* a reload shows the start page */ }
  };
  mark();
  const timer = window.setInterval(mark, 600_000);
  return () => window.clearInterval(timer);
}
