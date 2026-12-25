import { useEffect } from "react";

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
export type NativeAct = "search" | "back" | "account" | "settings" | "profile" | "support" | "call" | "tab";

export const nativeBarsOn = () => typeof navigator !== "undefined" && /\bVVVionShell\/2\b/.test(navigator.userAgent);

/** A dialog of the page covers the whole screen, so the bars of the app step aside. */
function dialogOpen() {
  for (const node of document.querySelectorAll<HTMLElement>("[aria-modal='true'],dialog[open],[data-vv-cover]")) {
    if (node.matches("[data-circle]") || node.closest("[inert]") || !node.getClientRects().length) continue;
    return true;
  }
  return false;
}

let shown: NativeBars[] = [];
let timer = 0;
let watching = false;
function publish() {
  timer = 0;
  const now = shown.filter((item) => item.over).at(-1) ?? shown.at(-1);
  const root = document.documentElement;
  const next = now ? JSON.stringify({ v: 1, ...now, cover: dialogOpen() }) : "";
  if ((root.dataset.vvBars ?? "") === next) return;
  if (next) root.dataset.vvBars = next; else delete root.dataset.vvBars;
}
const soon = () => { if (!timer) timer = window.setTimeout(publish, 30); };

export function useNativeBars(bars: NativeBars) {
  const key = JSON.stringify(bars);
  useEffect(() => {
    if (!nativeBarsOn()) return;
    const mine = JSON.parse(key) as NativeBars;
    shown.push(mine);
    if (!watching) {
      watching = true;
      new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-modal", "hidden", "inert"] });
    }
    soon();
    return () => { shown = shown.filter((item) => item !== mine); soon(); };
  }, [key]);
}

/** A button of the app's own bars. */
export function useNativeAct(act: (name: NativeAct, value: string) => void) {
  useEffect(() => {
    if (!nativeBarsOn()) return;
    const on = (event: Event) => {
      const { name, value } = (event as CustomEvent<{ name: NativeAct; value?: string }>).detail ?? {};
      if (name) act(name, value ?? "");
    };
    window.addEventListener("vv-native-act", on);
    return () => window.removeEventListener("vv-native-act", on);
  }, [act]);
}
