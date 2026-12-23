import { useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { closeNote, nextRate, noteSeconds, seekNote, subscribeVoice, toggleNote, voiceNote, voiceState } from "@/lib/ai/voice-note";
import { useTx } from "@/lib/lang";
import { VoiceShell } from "./voice-shell";

const serverState = voiceState();
export function useVoiceState() {
  return useSyncExternalStore(subscribeVoice, voiceState, () => serverState);
}

const BARS = 40;

/** A reply being read aloud. Absent until the reply has been voiced. */
export function VoiceNoteBar({ id }: { id: string }) {
  const tx = useTx();
  const state = useVoiceState();
  const note = voiceNote(id);
  if (!note) return null;
  const mine = state.id === id && state.status !== "idle";
  const total = noteSeconds(note);
  const done = mine ? note.parts.slice(0, state.part).reduce((sum, part) => sum + part.seconds, 0) + state.time : 0;
  const bars = Array.from({ length: BARS }, (_, index) => {
    let at = ((index + 0.5) / BARS) * total;
    for (const part of note.parts) {
      if (at < part.seconds) return part.bars[Math.min(part.bars.length - 1, Math.floor((at / part.seconds) * part.bars.length))] ?? 0.16;
      at -= part.seconds;
    }
    return 0.16;
  });
  return (
    <div className="my-2">
      <VoiceShell label={tx({ ru: "Озвучка ответа", en: "Reply read aloud", kk: "Жауаптың дыбысталуы" })} badge={tx({ ru: "Озвучка", en: "Read aloud", kk: "Дыбыстау" })}
        playing={mine && state.status === "playing"} loading={mine && state.status === "loading"} at={done} total={total} bars={bars} rate={state.rate}
        onToggle={() => toggleNote(id)} onRate={nextRate} onSeek={(seconds) => { if (total) seekNote(id, seconds / total); }}
        actions={<button type="button" className="press vp-button" onClick={() => closeNote(id)} aria-label={tx({ ru: "Убрать озвучку", en: "Dismiss", kk: "Дыбыстауды жабу" })}><X aria-hidden /></button>}>
        {mine && state.error ? <p role="alert" className="vp-text">{state.error}</p> : null}
      </VoiceShell>
    </div>
  );
}
