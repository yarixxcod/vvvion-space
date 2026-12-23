import { Spinner } from "./spinner";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Download, Pause, Play } from "lucide-react";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

export function isVoiceAudio(name: string, mime: string) {
  return /\.(ogg|opus)$/i.test(name) || /^(?:audio\/(?:ogg|opus|x-opus\+ogg|webm)|application\/ogg)(?:;|$)/i.test(mime) ||
    (/^voice\./i.test(name) && /^audio\//i.test(mime));
}

export function voiceClock(value: number) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

let activeVoice: HTMLAudioElement | null = null;
const MAX_WAVE_BYTES = 2_000_000;

function VoicePlayerInner({ src, name, bytes, synthetic = false, mine = false, download = true, title }: {
  src: string; name: string; bytes?: number; synthetic?: boolean; mine?: boolean; download?: boolean; title?: string;
}) {
  const tx = useTx();
  const audio = useRef<HTMLAudioElement>(null);
  const waveRequest = useRef<AbortController | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [wave, setWave] = useState<number[]>([]);

  useEffect(() => {
    const node = audio.current;
    return () => {
      waveRequest.current?.abort();
      node?.pause();
      if (activeVoice === node) activeVoice = null;
    };
  }, []);

  async function waveform() {
    if (waveRequest.current || (bytes !== undefined && bytes > MAX_WAVE_BYTES) || typeof AudioContext === "undefined") return;
    const request = new AbortController();
    waveRequest.current = request;
    let context: AudioContext | undefined;
    try {
      const url = new URL(src, location.href);
      if (url.origin !== location.origin && url.protocol !== "data:") return;
      const response = await fetch(url, { signal: request.signal, credentials: "same-origin" });
      if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_WAVE_BYTES) {
        await response.body?.cancel();
        return;
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const result = await reader.read();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > MAX_WAVE_BYTES) { await reader.cancel(); return; }
        chunks.push(result.value);
      }
      if (request.signal.aborted || !size) return;
      const buffer = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
      context = new AudioContext();
      const decoded = await context.decodeAudioData(buffer.buffer);
      const source = decoded.getChannelData(0);
      const bars = Array.from({ length: 40 }, (_, index) => {
        const start = Math.floor(source.length * index / 40);
        const end = Math.floor(source.length * (index + 1) / 40);
        const step = Math.max(1, Math.floor((end - start) / 128));
        let peak = 0;
        for (let i = start; i < end; i += step) peak = Math.max(peak, Math.abs(source[i]));
        return peak;
      });
      const max = Math.max(0.00001, ...bars);
      if (!request.signal.aborted) setWave(bars.map(peak => Math.max(0.09, Math.sqrt(peak / max))));
    } catch { /* Playback and seeking work without a waveform. */ }
    finally { await context?.close().catch(() => undefined); }
  }

  async function toggle() {
    const node = audio.current;
    if (!node) return;
    if (!node.paused) { node.pause(); return; }
    setFailed(false);
    setLoading(true);
    if (node.error) node.load();
    try { await node.play(); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }

  function cycleSpeed() {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    if (audio.current) audio.current.playbackRate = next;
    setSpeed(next);
  }

  const progress = duration > 0 ? Math.min(1, at / duration) : 0;
  const label = synthetic
    ? tx({ ru: "Голосовое от ИИ", en: "AI voice message", kk: "ЖИ дауыстық хабары" })
    : tx({ ru: "Голосовое сообщение", en: "Voice message", kk: "Дауыстық хабарлама" });

  return <div data-no-swipe data-voice-player className={cn("w-[21rem] max-w-full rounded-2xl border border-line bg-bg/60 p-3", mine && "bg-current/[0.04]")}>
    <div className="mb-2 flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-muted">
      <AudioLines className="size-3.5 shrink-0 text-accent" aria-hidden /> <span className="truncate">{title || label}</span>
      {synthetic ? <span className="ml-auto shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent">AI</span> : null}
    </div>
    <div className="flex min-w-0 items-center gap-2">
      <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-fg"
        aria-label={playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Воспроизвести", en: "Play", kk: "Ойнату" })} onClick={() => void toggle()} disabled={loading}>
        {loading ? <Spinner className="size-5" /> : playing ? <Pause className="size-5 fill-current" /> : <Play className="ml-0.5 size-5 fill-current" />}
      </button>
      <div className="min-w-0 flex-1">
        <label className="relative grid h-9 items-center text-accent">
          {wave.length ? <span aria-hidden className="pointer-events-none flex h-8 items-center gap-px">
            {wave.map((peak, index) => <span key={index} className={cn("min-w-px flex-1 rounded-full bg-current", (index + 0.5) / wave.length > progress && "opacity-35")} style={{height: `${peak * 100}%`}} />)}
          </span> : <span aria-hidden className="h-1 overflow-hidden rounded-full bg-current/20"><span className="block h-full rounded-full bg-current" style={{width: `${progress * 100}%`}} /></span>}
          <input aria-label={tx({ ru: "Позиция воспроизведения", en: "Playback position", kk: "Ойнату орны" })} type="range" min={0} max={duration || 1}
            value={Math.min(at, duration)} step={0.05} disabled={!duration} className="absolute inset-0 size-full cursor-pointer opacity-0 focus-visible:opacity-100"
            onChange={e => { const next = Number(e.currentTarget.value); if (audio.current) audio.current.currentTime = next; setAt(next); }} />
        </label>
        <div className="flex justify-between text-[10px] tabular-nums text-muted"><span>{voiceClock(at)}</span><span>{duration ? voiceClock(duration) : "—:—"}</span></div>
      </div>
      <button type="button" aria-label={tx({ ru: `Скорость ${speed}×`, en: `Speed ${speed}×`, kk: `Жылдамдық ${speed}×` })} className="press min-h-10 shrink-0 rounded-lg px-1.5 text-xs tabular-nums text-muted hover:bg-subtle" onClick={cycleSpeed}>{speed}×</button>
      {download ? <a href={src} download={name} rel="noreferrer" aria-label={tx({ ru: "Скачать аудио", en: "Download audio", kk: "Аудионы жүктеу" })} className="press grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-subtle"><Download className="size-4" /></a> : null}
    </div>
    {failed ? <p role="status" className="mt-2 text-xs text-muted">{tx({ru:"Аудио не открылось. Попробуйте ещё раз.",en:"Audio could not play. Try again.",kk:"Аудио ойнатылмады. Қайта көріңіз."})}</p> : null}
    <audio ref={audio} src={src} preload="metadata" playsInline
      onPlay={e => { const node = e.currentTarget; if (activeVoice && activeVoice !== node) activeVoice.pause(); activeVoice = node; setPlaying(true); void waveform(); }}
      onPause={() => setPlaying(false)} onEnded={e => { e.currentTarget.currentTime = 0; setAt(0); setPlaying(false); }}
      onTimeUpdate={e => setAt(e.currentTarget.currentTime)}
      onDurationChange={e => { const n = e.currentTarget.duration; if (Number.isFinite(n) && n > 0) setDuration(n); }}
      onError={() => { setFailed(true); setPlaying(false); setLoading(false); }} />
  </div>;
}

export function VoicePlayer(props: Parameters<typeof VoicePlayerInner>[0]) {
  const safe = /^(?:https:\/\/|blob:|data:audio\/|\/(?![/\\]))/i.test(props.src);
  return safe ? <VoicePlayerInner key={props.src} {...props} /> : null;
}
