import { PREF_THEME } from "./ai/defaults";
import { applyPaper, isPaper, PAPER_BG, PREF_PAPER, readStoredPaper, type PaperId } from "./ai/paper";
import type { ThemeMode } from "./ai/types";

export const APPEARANCE_EVENT = "vv-appearance";
/** "1" while the theme follows the device. PREF_THEME always holds the resolved mode. */
export const PREF_THEME_AUTO = "yaronetic.theme.auto";
export type Appearance = { theme: ThemeMode; paper: PaperId };
export type ThemeChoice = ThemeMode | "system";

export const systemTheme = (): ThemeMode => window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";

export function followsSystem(): boolean {
  try { return localStorage.getItem(PREF_THEME_AUTO) === "1"; } catch { return false; }
}

/** Browser bars and the area behind the page take the colour of the current theme. */
export function paintPage() {
  const root = document.documentElement;
  const paper = isPaper(root.dataset.paper ?? null) ? root.dataset.paper as PaperId : "plain";
  const color = PAPER_BG[paper][root.classList.contains("light") ? 1 : 0];
  root.style.backgroundColor = color;
  document.querySelectorAll('meta[name="theme-color"]').forEach((node) => node.setAttribute("content", color));
}

export function applyTheme(theme: ThemeMode) {
  document.documentElement.classList.toggle("light", theme === "light");
  paintPage();
}

function apply(appearance: Appearance) {
  // Also works on standalone pages that do not mount Studio.
  try {
    localStorage.setItem(PREF_THEME, appearance.theme);
    localStorage.setItem(PREF_PAPER, appearance.paper);
  } catch { /* Preferences still apply for the current page. */ }
  applyPaper(appearance.paper);
  applyTheme(appearance.theme);
  window.dispatchEvent(new CustomEvent<Appearance>(APPEARANCE_EVENT, { detail: appearance }));
}

export function selectAppearance(choice: ThemeChoice, paper: PaperId): Appearance {
  try {
    if (choice === "system") localStorage.setItem(PREF_THEME_AUTO, "1");
    else localStorage.removeItem(PREF_THEME_AUTO);
  } catch { /* unavailable */ }
  const appearance = { theme: choice === "system" ? systemTheme() : choice, paper };
  apply(appearance);
  return appearance;
}

/** Switches the open page when the device goes from day to night. */
export function watchSystemTheme(): () => void {
  const query = window.matchMedia("(prefers-color-scheme: light)");
  const sync = () => {
    if (!followsSystem()) return;
    const theme = systemTheme();
    if (document.documentElement.classList.contains("light") === (theme === "light")) return;
    apply({ theme, paper: readStoredPaper(document.documentElement.dataset.paper ?? null) });
  };
  sync();
  query.addEventListener("change", sync);
  return () => query.removeEventListener("change", sync);
}
