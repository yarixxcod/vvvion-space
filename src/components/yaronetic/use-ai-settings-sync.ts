import { useEffect, useRef, useState } from "react";
import { isFaceVariant, type FaceVariant } from "@/components/yaronetic/model-face";
import { openWornLook, setWornLook } from "@/components/yaronetic/worn-look";
import { getAiSettings, saveAiSettings, type AiSettingsPatch } from "@/lib/ai/ai-settings";
import { readVoiceReplies, watchVoiceReplies, writeVoiceReplies } from "@/lib/ai/voice-reply";

type State = { face: string; prompt: string; voice: boolean };
/** The face, the instructions and voice replies are one for the account: what is changed here comes to the app, and back. */
export function useAiSettingsSync(userId: string | null, ready: boolean, face: FaceVariant, prompt: string, usual: string, apply: (next: { face?: FaceVariant; prompt?: string }) => void) {
  const known = useRef<(State & { user: string }) | null>(null), put = useRef(apply);
  const [voice, setVoice] = useState(false), [loaded, setLoaded] = useState(false);
  put.current = apply;
  useEffect(() => userId ? watchVoiceReplies(() => setVoice(readVoiceReplies(userId) === "auto")) : undefined, [userId]);
  useEffect(() => {
    known.current = null;
    setLoaded(false);
    if (ready) openWornLook(userId);
    if (!ready || !userId) return;
    let live = true;
    const pull = () => void getAiSettings().then((now) => {
      if (!live) return;
      const mine = known.current;
      setWornLook(now.look);
      if (now.known) {
        // A change made here a moment ago is still on its way: it is newer than this answer.
        known.current = { user: userId, face: now.face, prompt: now.prompt ?? usual, voice: now.voice };
        if (!mine || mine.face !== now.face || mine.prompt !== (now.prompt ?? usual)) put.current({ ...(isFaceVariant(now.face) ? { face: now.face } : {}), prompt: now.prompt ?? usual });
        if (!mine || mine.voice !== now.voice) writeVoiceReplies(userId, now.voice ? "auto" : "off");
      } else known.current ??= { user: userId, face: "pebble", prompt: usual, voice: false };
      setLoaded(true);
    }, () => undefined);
    pull();
    // The home of the pet saves the face itself and only tells about it.
    const worn = (event: Event) => { const next = (event as CustomEvent<unknown>).detail; if (typeof next === "string" && isFaceVariant(next)) { if (known.current) known.current = { ...known.current, face: next }; put.current({ face: next }); } };
    window.addEventListener("vv-face", worn);
    const back = () => { if (document.visibilityState === "visible") pull(); };
    document.addEventListener("visibilitychange", back);
    return () => { live = false; document.removeEventListener("visibilitychange", back); window.removeEventListener("vv-face", worn); };
  }, [ready, userId, usual]);
  useEffect(() => {
    const before = known.current;
    if (!loaded || !before || before.user !== userId) return;
    const patch: AiSettingsPatch = { ...(before.face !== face ? { face } : {}), ...(before.prompt !== prompt ? { prompt: prompt === usual ? "" : prompt } : {}), ...(before.voice !== voice ? { voice } : {}) };
    if (!Object.keys(patch).length) return;
    const timer = window.setTimeout(() => { known.current = { user: before.user, face, prompt, voice }; void saveAiSettings({ data: patch }).catch(() => { known.current = before; }); }, 900);
    return () => window.clearTimeout(timer);
  }, [loaded, userId, face, prompt, voice, usual]);
}
