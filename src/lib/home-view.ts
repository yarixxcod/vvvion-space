import { createIsomorphicFn } from "@tanstack/react-start";
import { IN_APP, newcomer } from "./newcomer";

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
