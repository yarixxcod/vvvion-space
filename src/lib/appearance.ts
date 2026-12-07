import { PREF_THEME } from "./ai/defaults";
import { applyPaper, PREF_PAPER, type PaperId } from "./ai/paper";
import type { ThemeMode } from "./ai/types";

export const APPEARANCE_EVENT = "vv-appearance";
export type Appearance = { theme: ThemeMode; paper: PaperId };

export function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  root.classList.toggle("light", theme === "light");
  if (root.style.backgroundColor) root.style.backgroundColor = theme === "light" ? "#f4f2ee" : "#0c0c0e";
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "light" ? "#f4f1ea" : "#0c0c0e");
}

export function selectAppearance(appearance: Appearance) {
  const { theme, paper } = appearance;
  // Also works on standalone pages that do not mount Studio.
  try {
    localStorage.setItem(PREF_THEME, theme);
    localStorage.setItem(PREF_PAPER, paper);
  } catch { /* Preferences still apply for the current page. */ }
  applyTheme(theme);
  applyPaper(paper);
  window.dispatchEvent(new CustomEvent<Appearance>(APPEARANCE_EVENT, { detail: appearance }));
}
