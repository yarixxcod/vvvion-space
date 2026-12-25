import { Spinner } from "./spinner";
import type { ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { useTx } from "@/lib/lang";

export function voiceClock(value: number) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** card: on the page. bubble: inside a neutral message. accent: inside an accent-coloured message. */
export type VoiceSurface = "card" | "bubble" | "accent";

/** The one look of every voice message: chat, Circle, Disk and read-aloud. */
export function VoiceShell({ label, badge, surface = "card", playing, loading, at, total, bars, rate, onToggle, onSeek, onRate, actions, children }: {
  label: string; badge?: string; surface?: VoiceSurface;
  playing: boolean; loading: boolean; at: number; total: number; bars: readonly number[]; rate: number;
  onToggle: () => void; onSeek: (seconds: number) => void; onRate: () => void;
  actions?: ReactNode; children?: ReactNode;
}) {
  const tx = useTx();
  const progress = total > 0 ? Math.min(1, at / total) : 0;
  return (
    <div data-no-swipe data-voice-player className="vp" data-surface={surface} role="group" aria-label={label}>
      <button type="button" className="press vp-play" onClick={onToggle}
        aria-label={loading ? tx({ ru: "Остановить загрузку", en: "Stop loading", kk: "Жүктеуді тоқтату" }) : playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Воспроизвести", en: "Play", kk: "Ойнату" })}>
        {loading ? <Spinner /> : playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </button>
      <div className="vp-body">
        <label className="vp-wave">
          <span aria-hidden="true" className="vp-bars">
            {bars.map((level, index) => <i key={index} data-on={(index + 0.5) / bars.length <= progress || undefined} style={{ blockSize: `${Math.round(level * 100)}%` }} />)}
          </span>
          <input type="range" min={0} max={total || 1} step={0.05} value={Math.min(at, total || 1)} disabled={!total}
            aria-label={tx({ ru: "Позиция воспроизведения", en: "Playback position", kk: "Ойнату орны" })} aria-valuetext={`${voiceClock(at)} / ${voiceClock(total)}`}
            onChange={(event) => onSeek(Number(event.currentTarget.value))} />
        </label>
        <div className="vp-line">
          <span>{total ? `${voiceClock(at)} / ${voiceClock(total)}` : at > 0 || playing ? voiceClock(at) : "–:––"}</span>
          {badge ? <span>{badge}</span> : null}
        </div>
      </div>
      <div className="vp-actions">
        {actions}
        <button type="button" className="press vp-button" onClick={onRate}
          aria-label={tx({ ru: `Скорость ${rate}×`, en: `Speed ${rate}×`, kk: `Жылдамдық ${rate}×` })}>{rate}×</button>
      </div>
      {children}
    </div>
  );
}
