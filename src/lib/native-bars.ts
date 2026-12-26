import { useEffect } from "react";
import { desktopHas } from "@/lib/app-bridge";
import { useCurrentUser } from "@/lib/auth/use-current-user";

/**
 * The Android app draws the header and the bottom menu itself, over the page, in every section. The page keeps the same room for them
 * (its own bars are only invisible) and tells the app what they should show. An ordinary browser never gets here.
 */
export type NativeBars = {
  /** Which menu is at the bottom. */
  tabs: "circle" | "work" | "";
  /** The section that is on: chat, feed, play… or chat, forge, studio, artifacts. */
  tab: string;
  title: string;
  /** Whether the header of the section is on the screen. */
  head: boolean;
  back: "home" | "service" | "";
  unread: number;
  admin?: boolean;
  /** Circle lies over the page with the models: its bars win. */
  over?: boolean;
};
export type NativeAct = "search" | "back" | "account" | "settings" | "profile" | "support" | "call" | "jobs" | "chat-settings" | "tab" | "about" | "theme" | "lang" | "refresh" | "sign-out" | "signed-out";

/** The desktop program draws the header and the side menu itself; the page keeps no room for them. */
export const desktopBarsOn = () => desktopHas("bars");
export const nativeBarsOn = () => typeof navigator !== "undefined" && /\bVVVionShell\/2\b/.test(navigator.userAgent);

/** A dialog of the page covers the whole screen, so the bars of the app step aside. */
function dialogOpen() {
  for (const node of document.querySelectorAll<HTMLElement>("[aria-modal='true'],dialog[open],[data-vv-cover],[role$='dialog'][data-state='open']")) {
    if (node.matches("[data-circle]") || node.closest("[data-radix-popper-content-wrapper]") || node.closest("[inert]") || !node.getClientRects().length) continue;
    return true;
  }
  return false;
}

/** One of them takes the whole window with its own ground: the player, a film, a book. Then the side menu of a tablet steps aside too. */
function dialogFull() {
  for (const node of document.querySelectorAll<HTMLElement>("[aria-modal='true'],dialog[open],[data-vv-cover]")) {
    if (node.matches("[data-circle]") || node.closest("[inert]")) continue;
    const box = node.getBoundingClientRect();
    if (box.width < innerWidth - 2 || box.height < innerHeight - 2) continue;
    if (node.matches(".vv-player")) return true;
    const ground = getComputedStyle(node).backgroundColor;
    if (ground !== "transparent" && !/^rgba\(.*,\s*0?\.?\d*\)$|\/\s*0?\.\d+\)$|\/\s*0\)$/.test(ground)) return true;
  }
  return false;
}

/** How far above the bottom edge the menu stands, in CSS pixels. Null: this menu is not on the screen now (typing, a wide window). */
function low(tabs: NativeBars["tabs"]): number | null {
  const bar = tabs && document.querySelector(tabs === "circle" ? ".circle-nav" : ".wd");
  const box = bar && bar.getClientRects()[0];
  return box ? Math.max(0, Math.round(innerHeight - box.bottom)) : null;
}
/** Where the page leaves a place for the mini player of the app, from the bottom edge. */
function miniPlace(): number | null {
  const box = document.querySelector("[data-player-mini]")?.getClientRects()[0];
  return box ? Math.max(0, Math.round(innerHeight - box.bottom)) : null;
}
const headShown = () => Boolean(document.querySelector("header[data-site-bar]")?.getClientRects().length);

let shown: NativeBars[] = [];
let timer = 0;
let watching = false;
type Me = { name: string; image: string | null } | null;
let me: Me = null;
let told = "";
/** What the header of the desktop program shows. Null: a page without sections, such as the terms. */
export function desktopBars(now: NativeBars | undefined, person: Me): Record<string, unknown> | null {
  if (!now) return person ? { v: 1, tab: "", title: "", back: false, unread: 0, admin: false, search: false, me: person } : null;
  return {
    v: 1, tab: now.tabs === "work" ? (now.tab === "chat" ? "ai" : now.tab) : now.tab, title: now.title.slice(0, 60), back: now.back === "service",
    unread: Math.max(0, Math.min(999, now.unread)), admin: now.admin === true, search: now.over === true || now.tabs === "work" && now.tab === "chat", me: person,
  };
}
function publish() {
  timer = 0;
  const now = shown.filter((item) => item.over).at(-1) ?? shown.at(-1);
  if (desktopBarsOn()) {
    const next = desktopBars(now, me);
    const key = JSON.stringify(next);
    if (key !== told) { told = key; void window.VvvionDesktop?.bars?.(next); }
    return;
  }
  const root = document.documentElement;
  const next = now ? JSON.stringify({ v: 1, ...now, head: now.head && headShown(), low: low(now.tabs), mini: miniPlace(), cover: dialogOpen(), full: dialogFull() }) : "";
  if ((root.dataset.vvBars ?? "") === next) return;
  if (next) root.dataset.vvBars = next; else delete root.dataset.vvBars;
}
const soon = () => { if (!timer) timer = window.setTimeout(publish, 30); };

export function useNativeBars(bars: NativeBars) {
  const key = JSON.stringify(bars);
  const user = useCurrentUser();
  const person = user && !user.isDevFallback ? JSON.stringify({ name: (user.displayName || user.primaryEmail || "").slice(0, 60), image: user.profileImageUrl?.startsWith("/api/avatar/") ? user.profileImageUrl.slice(0, 200) : null }) : "";
  useEffect(() => {
    if (!desktopBarsOn()) return;
    me = person ? JSON.parse(person) as Me : null;
    soon();
  }, [person]);
  useEffect(() => {
    if (!nativeBarsOn() && !desktopBarsOn()) return;
    const mine = JSON.parse(key) as NativeBars;
    shown.push(mine);
    if (!watching && nativeBarsOn()) {
      watching = true;
      new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal", "hidden", "inert"] });
      // The player under the menu and the keyboard move it through the root element.
      new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
      window.addEventListener("resize", soon);
    }
    soon();
    return () => { shown = shown.filter((item) => item !== mine); soon(); };
  }, [key]);
}

/** A button of the app's own bars. */
export function useNativeAct(act: (name: NativeAct, value: string) => void) {
  useEffect(() => {
    if (!nativeBarsOn() && !desktopBarsOn()) return;
    const on = (event: Event) => {
      const { name, value } = (event as CustomEvent<{ name: NativeAct; value?: string }>).detail ?? {};
      if (name) act(name, value ?? "");
    };
    window.addEventListener("vv-native-act", on);
    return () => window.removeEventListener("vv-native-act", on);
  }, [act]);
}
