import { useEffect, useRef } from "react";
import { worthKeeping, type Artifact } from "@/lib/artifacts";
import { saveArtifact } from "@/lib/social/saved-artifacts";

const PREF = "vvvion.artifacts.auto";
export function keepsArtifacts(): boolean {
  try { return localStorage.getItem(PREF) !== "0"; } catch { return true; }
}
export function setKeepsArtifacts(on: boolean) {
  try { if (on) localStorage.removeItem(PREF); else localStorage.setItem(PREF, "0"); } catch { /* stays as it was */ }
}

/** Finished work from an ordinary chat goes to the shelf by itself: only the answer that has just ended, never an old chat being read. */
export function useKeptArtifacts({ artifacts, chatId, streaming, lastMessage, enabled }: {
  artifacts: Artifact[]; chatId: string | null; streaming: boolean; lastMessage?: { id: string; role: string }; enabled: boolean;
}) {
  const live = useRef<string | null>(null);
  useEffect(() => {
    if (streaming) { live.current = chatId; return; }
    if (!enabled || !chatId || live.current !== chatId || lastMessage?.role !== "assistant") return;
    live.current = null;
    if (!keepsArtifacts()) return;
    for (const item of artifacts.filter((row) => row.versions.at(-1)?.messageId === lastMessage.id && worthKeeping(row)).slice(0, 5)) {
      // Quiet on purpose: the content is in the chat anyway.
      void saveArtifact({ data: { key: item.key, title: item.title, kind: item.kind, lang: item.lang, chatId: item.chatId, versions: item.versions, auto: true } }).catch(() => undefined);
    }
  }, [streaming, artifacts, chatId, enabled, lastMessage]);
}
