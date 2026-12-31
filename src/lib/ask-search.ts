/** The search lives in the app itself: a page beside it leaves a word that the search should open there. */
const KEY = "vv-ask-search";
export function askSearch() { try { sessionStorage.setItem(KEY, "1"); } catch { /* private mode */ } }
export function searchAsked(): boolean {
  try { const asked = sessionStorage.getItem(KEY) === "1"; sessionStorage.removeItem(KEY); return asked; } catch { return false; }
}
