import { Spinner } from "./spinner";
import { useEffect, useId, useRef, useState } from "react";
import { Download } from "lucide-react";
import { nextVoiceRate, readVoiceRate, VOICE_START } from "@/lib/ai/voice-rate";
import { canTranscribe, TranscriptError, voiceTranscript, type TranscriptProblem } from "@/lib/ai/voice-transcript";
import { useTx } from "@/lib/lang";
import { VoiceShell, voiceClock, type VoiceSurface } from "./voice-shell";

export { voiceClock };

export function isVoiceAudio(name: string, mime: string) {
  return /\.(ogg|opus)$/i.test(name) || /^(?:audio\/(?:ogg|opus|x-opus\+ogg|webm)|application\/ogg)(?:;|$)/i.test(mime) ||
    (/^voice\./i.test(name) && /^audio\//i.test(mime));
}

const BARS = 40;
const MAX_WAVE_BYTES = 2_000_000;
/** Short recordings show their real shape as soon as they are on screen. */
const EAGER_WAVE_BYTES = 400_000;
const FLAT = Array.from({ length: BARS }, () => 0.16);

const savingData = () => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

async function readWave(src: string, signal: AbortSignal): Promise<number[] | null> {
  const url = new URL(src, location.href);
  if (typeof OfflineAudioContext === "undefined" || (url.origin !== location.origin && url.protocol !== "data:" && url.protocol !== "blob:")) return null;
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_WAVE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const bytes = await response.arrayBuffer();
  if (signal.aborted || !bytes.byteLength || bytes.byteLength > MAX_WAVE_BYTES) return null;
  // An offline context decodes without touching the speakers or the page limit of live ones.
  const context = new OfflineAudioContext(1, 1, 44_100);
  const source = (await context.decodeAudioData(bytes)).getChannelData(0);
  // Loudness, not peaks: speech peaks are nearly equal and draw a solid block.
  const levels = Array.from({ length: BARS }, (_, index) => {
    const start = Math.floor(source.length * index / BARS);
    const end = Math.floor(source.length * (index + 1) / BARS);
    const step = Math.max(1, Math.floor((end - start) / 400));
    let sum = 0;
    let count = 0;
    for (let i = start; i < end; i += step) { sum += source[i]! ** 2; count++; }
    return Math.sqrt(sum / Math.max(1, count));
  });
  const max = Math.max(0.00001, ...levels);
  return levels.map((level) => Math.max(0.12, (level / max) ** 0.8));
}

function VoicePlayerInner({ src, name, bytes, synthetic = false, surface = "card", download = true, title, text, transcriptKey }: {
  src: string; name: string; bytes?: number; synthetic?: boolean; surface?: VoiceSurface; download?: boolean; title?: string;
  /** Known words of the message. Without them the recording is recognised on request. */
  text?: string; transcriptKey?: string;
}) {
  const tx = useTx();
  const textId = useId();
  const audio = useRef<HTMLAudioElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const waveRequest = useRef<AbortController | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [wave, setWave] = useState<readonly number[]>(FLAT);
  const [open, setOpen] = useState(false);
  const [spoken, setSpoken] = useState<string | null>(null);
  const [problem, setProblem] = useState<TranscriptProblem | null>(null);

  function loadWave() {
    if (waveRequest.current || (bytes !== undefined && bytes > MAX_WAVE_BYTES)) return;
    const request = new AbortController();
    waveRequest.current = request;
    // Playback and seeking work without a waveform.
    void readWave(src, request.signal).then((levels) => { if (levels && !request.signal.aborted) setWave(levels); }, () => undefined);
  }
  useEffect(() => {
    setRate(readVoiceRate());
    const node = audio.current;
    const quiet = (event: Event) => { if ((event as CustomEvent<unknown>).detail !== node) node?.pause(); };
    window.addEventListener(VOICE_START, quiet);
    let observer: IntersectionObserver | undefined;
    if (root.current && bytes !== undefined && bytes <= EAGER_WAVE_BYTES && !savingData() && !document.documentElement.classList.contains("vv-lowend")) {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer?.disconnect();
        loadWave();
      });
      observer.observe(root.current);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener(VOICE_START, quiet);
      waveRequest.current?.abort();
      node?.pause();
    };
    // The component is keyed by its source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle() {
    const node = audio.current;
    if (!node) return;
    if (loading || !node.paused) { node.pause(); setLoading(false); return; }
    setFailed(false);
    setLoading(true);
    if (node.error) node.load();
    node.playbackRate = rate;
    try { await node.play(); }
    catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true); }
    finally { setLoading(false); }
  }
  function changeRate() {
    const next = nextVoiceRate(rate);
    if (audio.current) audio.current.playbackRate = next;
    setRate(next);
  }
  const readable = Boolean(text?.trim()) || canTranscribe(bytes);
  function toggleText() {
    if (open && !problem) { setOpen(false); return; }
    setOpen(true);
    if (text?.trim() || spoken) return;
    setProblem(null);
    void voiceTranscript(transcriptKey || src, src, name).then(setSpoken, (error: unknown) => setProblem(error instanceof TranscriptError ? error.problem : "failed"));
  }

  const label = title || (synthetic
    ? tx({ ru: "Голосовое от ИИ", en: "AI voice message", kk: "ЖИ дауыстық хабары" })
    : tx({ ru: "Голосовое сообщение", en: "Voice message", kk: "Дауыстық хабарлама" }));
  const words = text?.trim() || spoken;
  return <div ref={root} className="min-w-0 max-w-full">
    <VoiceShell label={label} surface={surface} badge={title || (synthetic ? tx({ ru: "ИИ", en: "AI", kk: "ЖИ" }) : undefined)} playing={playing} loading={loading}
      at={at} total={duration} bars={wave} rate={rate} onToggle={() => void toggle()} onRate={changeRate}
      onSeek={(next) => { if (audio.current) audio.current.currentTime = next; setAt(next); }}
      actions={<>
        {download ? <a href={src} download={name} rel="noreferrer" className="press vp-button vp-save" aria-label={tx({ ru: "Скачать аудио", en: "Download audio", kk: "Аудионы жүктеу" })}><Download aria-hidden /></a> : null}
        {readable ? <button type="button" className="press vp-button" aria-expanded={open} aria-controls={textId} onClick={toggleText}
          aria-label={open ? tx({ ru: "Скрыть текст", en: "Hide text", kk: "Мәтінді жасыру" }) : tx({ ru: "Показать текст", en: "Show text", kk: "Мәтінді көрсету" })}><span aria-hidden="true">Аа</span></button> : null}
      </>}>
      {open ? <div id={textId} className="vp-text" role="status">
        {words ? <><span className="vp-kind">{synthetic ? tx({ ru: "Текст", en: "Text", kk: "Мәтін" }) : tx({ ru: "AI-расшифровка", en: "AI transcript", kk: "AI мәтіні" })}</span>{words}</> : problem ? <>
          {problem === "busy" ? tx({ ru: "Слишком много расшифровок подряд. Нажмите «Аа» через пару минут.", en: "Too many transcripts in a row. Tap “Аа” again in a few minutes.", kk: "Қатарынан тым көп сұрау. Бірнеше минуттан кейін «Аа» басыңыз." })
            : problem === "silent" ? tx({ ru: "В записи не удалось разобрать слова.", en: "No words could be made out.", kk: "Жазбадан сөздер анықталмады." })
            : tx({ ru: "Расшифровать не получилось. Нажмите «Аа», чтобы повторить.", en: "Couldn’t transcribe. Tap “Аа” to try again.", kk: "Мәтінге айналдыру мүмкін болмады. Қайталау үшін «Аа» басыңыз." })}
        </> : <span className="inline-flex items-center gap-2"><Spinner />{tx({ ru: "Расшифровываю…", en: "Transcribing…", kk: "Мәтінге айналдырылуда…" })}</span>}
      </div> : null}
      {failed ? <p role="alert" className="vp-text">{tx({ ru: "Аудио не открылось. Попробуйте ещё раз.", en: "Audio could not play. Try again.", kk: "Аудио ойнатылмады. Қайта көріңіз." })}</p> : null}
    </VoiceShell>
    <audio ref={audio} src={src} preload="metadata" playsInline
      onPlay={(event) => { window.dispatchEvent(new CustomEvent(VOICE_START, { detail: event.currentTarget })); setPlaying(true); loadWave(); }}
      onPause={() => setPlaying(false)} onEnded={(event) => { event.currentTarget.currentTime = 0; setAt(0); setPlaying(false); }}
      onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
      onDurationChange={(event) => { const seconds = event.currentTarget.duration; if (Number.isFinite(seconds) && seconds > 0) setDuration(seconds); }}
      onError={() => { setFailed(true); setPlaying(false); setLoading(false); }} />
  </div>;
}

export function VoicePlayer(props: Parameters<typeof VoicePlayerInner>[0]) {
  const safe = /^(?:https:\/\/|blob:|data:audio\/|\/(?![/\\]))/i.test(props.src);
  return safe ? <VoicePlayerInner key={props.src} {...props} /> : null;
}
