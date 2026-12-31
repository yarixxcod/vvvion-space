export type AccountPanel = "profile" | "settings" | "about";
export function openAccountPanel(view: AccountPanel | "support" | "achievements") {
  window.dispatchEvent(new CustomEvent("vv-account-panel", { detail: view }));
}
