import { useSyncExternalStore, type CSSProperties } from "react";
import { Loader2, Pause, Play, X } from "lucide-react";
import { closeNote, nextRate, noteSeconds, seekNote, subscribeVoice, toggleNote, voiceNote, voiceState } from "@/lib/ai/voice-note";
import { useTx } from "@/lib/lang";
import "./voice-note.css";

const serverState = voiceState();
export function useVoiceState() {
  return useSyncExternalStore(subscribeVoice, voiceState, () => serverState);
}

const BARS = 42;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** A voice message under the assistant's reply. Absent until the reply has been voiced. */
export function VoiceNoteBar({ id }: { id: string }) {
  const tx = useTx();
  const state = useVoiceState();
  const note = voiceNote(id);
  if (!note) return null;
  const mine = state.id === id && state.status !== "idle";
  const total = noteSeconds(note);
  const done = mine ? note.parts.slice(0, state.part).reduce((sum, part) => sum + part.seconds, 0) + state.time : 0;
  const progress = total ? Math.min(1, done / total) : 0;
  const bars = Array.from({ length: BARS }, (_, index) => {
    let at = ((index + 0.5) / BARS) * total;
    for (const part of note.parts) {
      if (at < part.seconds) return part.bars[Math.min(part.bars.length - 1, Math.floor((at / part.seconds) * part.bars.length))];
      at -= part.seconds;
    }
    return 0.12;
  });
  const busy = mine && state.status === "loading";
  const playing = mine && state.status === "playing";
  return (
    <div className="vn" role="group" aria-label={tx({ ru: "Голосовое сообщение", en: "Voice message", kk: "Дауыстық хабарлама" })}>
      <button type="button" className="press vn-play" onClick={() => toggleNote(id)}
        aria-label={busy ? tx({ ru: "Остановить загрузку", en: "Stop loading", kk: "Жүктеуді тоқтату" }) : playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}>
        {busy ? <Loader2 aria-hidden className="animate-spin" /> : playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>
      <div className="vn-wave" role="slider" tabIndex={0} aria-label={tx({ ru: "Перемотка", en: "Seek", kk: "Айналдыру" })}
        aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(done)} aria-valuetext={`${clock(done)} / ${clock(total)}`}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          seekNote(id, (event.clientX - box.left) / box.width);
        }}
        onKeyDown={(event) => {
          const step = event.key === "ArrowRight" ? 5 : event.key === "ArrowLeft" ? -5 : 0;
          if (!step || !total) return;
          event.preventDefault();
          seekNote(id, (done + step) / total);
        }}>
        {bars.map((level, index) => (
          <span key={index} data-on={(index + 0.5) / BARS <= progress || undefined} style={{ "--h": level } as CSSProperties} />
        ))}
      </div>
      <span className="vn-time">{clock(mine ? done : total)}</span>
      <button type="button" className="press vn-rate" onClick={nextRate} aria-label={`${tx({ ru: "Скорость", en: "Speed", kk: "Жылдамдық" })}: ${state.rate}×`}>{state.rate}×</button>
      <button type="button" className="press vn-close" onClick={() => closeNote(id)} aria-label={tx({ ru: "Убрать голосовое", en: "Dismiss voice message", kk: "Дауыстық хабарламаны жабу" })}><X aria-hidden /></button>
      {mine && state.error ? <p role="alert" className="vn-error">{state.error}</p> : null}
    </div>
  );
}
