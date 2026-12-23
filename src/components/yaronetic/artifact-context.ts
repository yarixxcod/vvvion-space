import { createContext, useContext } from "react";

/** Set only where a panel can show the content; elsewhere code blocks stay ordinary code blocks. */
export const ArtifactOpener = createContext<((code: string) => void) | null>(null);
export const useArtifactOpener = () => useContext(ArtifactOpener);

export const COMPOSE_KEY = "vvvion.compose.v1";
type Handed = { text: string; chat: string; file?: { name: string; mime: string; text: string } };
/** Hands a draft, and content the target chat has not seen, to the chat screen across a route change. */
export function handDraft(text: string, chat = "", file?: Handed["file"]) {
  try { sessionStorage.setItem(COMPOSE_KEY, JSON.stringify({ text, chat, file })); } catch { /* The chat still opens. */ }
}
export function peekDraft(): Handed | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(COMPOSE_KEY) ?? "null") as Handed | null;
    return value && typeof value.text === "string" && typeof value.chat === "string" ? value : null;
  } catch { return null; }
}
export function dropDraft() {
  try { sessionStorage.removeItem(COMPOSE_KEY); } catch { /* optional */ }
}
