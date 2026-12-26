import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, CameraOff, Pause, Play, SwitchCamera, Trash2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { Spinner } from "@/components/yaronetic/spinner";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import { txNow, useTx } from "@/lib/lang";
import { pauseTrack } from "@/lib/player/store";
import { ROUND_LIMIT, roundName, roundSeconds } from "@/lib/social/round-note";
import "./round-note.css";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const LENGTH = 2 * Math.PI * 48.5;

function Ring({ part, tone }: { part: number; tone?: string }) {
  return <svg className="rn-ring" viewBox="0 0 100 100" aria-hidden data-tone={tone}><circle cx="50" cy="50" r="48.5" /><circle cx="50" cy="50" r="48.5" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - Math.min(1, Math.max(0, part)))} /></svg>;
}

/** Plays without sound while it is on the screen; a tap starts it from the beginning with sound. Only one is heard at a time. */
let loud: HTMLVideoElement | null = null;
export function RoundNote({ src, name, progress, onStop, children }: { src: string | null; name: string; progress?: number; onStop?: () => void; children?: ReactNode }) {
  const tx = useTx();
  const video = useRef<HTMLVideoElement>(null);
  const [sound, setSound] = useState(false);
  const [paused, setPaused] = useState(false);
  const [at, setAt] = useState(0);
  const total = roundSeconds(name);
  const calm = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const node = video.current;
    if (!node || !src) return;
    const seen = new IntersectionObserver((rows) => {
      const shown = rows.at(-1)?.isIntersecting ?? false;
      if (!shown) { node.pause(); if (loud === node) hush(node); }
      else if (!calm || loud === node) void node.play().catch(() => undefined);
    }, { threshold: 0.35 });
    seen.observe(node);
    return () => { seen.disconnect(); if (loud === node) loud = null; };
  }, [src, calm]);
  /** Back to the silent loop. */
  function hush(node: HTMLVideoElement) {
    if (loud === node) loud = null;
    node.muted = true;
    node.loop = true;
    setSound(false);
    setPaused(false);
  }
  function tap() {
    const node = video.current;
    if (!node) return;
    if (sound) {
      if (node.paused) { setPaused(false); void node.play(); } else { setPaused(true); node.pause(); }
      return;
    }
    if (loud) loud.dispatchEvent(new Event("vv-hush"));
    pauseTrack();
    loud = node;
    node.muted = false;
    node.loop = false;
    node.currentTime = 0;
    setSound(true);
    setPaused(false);
    void node.play().catch(() => hush(node));
  }
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    const quiet = () => { hush(node); void node.play().catch(() => undefined); };
    node.addEventListener("vv-hush", quiet);
    return () => node.removeEventListener("vv-hush", quiet);
  });

  const length = total || (video.current && Number.isFinite(video.current.duration) ? video.current.duration : 0);
  const busy = progress !== undefined;
  return (
    <div className="rn" data-sound={sound ? "" : undefined}>
      <button type="button" className="press rn-disc" disabled={!src} onClick={busy ? onStop : tap}
        aria-label={busy ? tx({ ru: "Остановить отправку", en: "Stop sending", kk: "Жіберуді тоқтату" }) : sound && !paused ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Видеосообщение, смотреть со звуком", en: "Video message, play with sound", kk: "Бейнехабар, дыбыспен қарау" })}>
        {src ? <video ref={video} src={src} muted loop playsInline preload="auto" disablePictureInPicture
          onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)} onEnded={(event) => { const node = event.currentTarget; hush(node); node.currentTime = 0; if (!calm) void node.play().catch(() => undefined); }} /> : <Spinner />}
        {sound || busy ? <Ring part={busy ? progress : length ? at / length : 0} /> : null}
        {busy ? <i className="rn-mark"><Spinner /></i> : paused ? <i className="rn-mark"><Play aria-hidden /></i> : null}
      </button>
      <div className="rn-foot"><span className="rn-time">{clock(sound && length ? Math.max(0, length - at) : length)}{sound ? null : <VolumeX aria-hidden />}</span>{children}</div>
    </div>
  );
}

const FORMATS = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4"];
export const canRecordRound = () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && FORMATS.some((type) => MediaRecorder.isTypeSupported(type));

/** Records at once, up to a minute. "Send" sends right away, "stop" lets one look first. */
export function RoundRecorder({ onSend, onClose }: { onSend: (file: File) => void; onClose: () => void }) {
  const tx = useTx();
  const live = useRef<HTMLVideoElement>(null);
  const job = useRef<{ stream?: MediaStream; recorder?: MediaRecorder; chunks: Blob[]; began: number; send: boolean; gone: boolean }>({ chunks: [], began: 0, send: false, gone: false });
  const [phase, setPhase] = useState<"ask" | "rec" | "ready" | "no">("ask");
  const [seconds, setSeconds] = useState(0);
  const [back, setBack] = useState(false);
  const [many, setMany] = useState(false);
  const [clip, setClip] = useState<{ file: File; url: string } | null>(null);
  const [round, setRound] = useState(0);
  const send = useRef(onSend);
  const close = useRef(onClose);
  useEffect(() => { send.current = onSend; close.current = onClose; });

  useEffect(() => pushBackLayer(() => close.current()), []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);
  useEffect(() => {
    pauseTrack();
    const now: typeof job.current = { chunks: [], began: 0, send: false, gone: false };
    job.current = now;
    let timer = 0;
    const free = () => { window.clearInterval(timer); now.stream?.getTracks().forEach((track) => track.stop()); };
    async function start() {
      try {
        now.stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: back ? "environment" : "user", width: { ideal: 480 }, height: { ideal: 480 }, aspectRatio: { ideal: 1 }, frameRate: { ideal: 30, max: 30 } },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch { if (!now.gone) setPhase("no"); return; }
      if (now.gone) { free(); return; }
      if (live.current) { live.current.srcObject = now.stream; void live.current.play().catch(() => undefined); }
      void navigator.mediaDevices.enumerateDevices().then((all) => { if (!now.gone) setMany(all.filter((item) => item.kind === "videoinput").length > 1); }).catch(() => undefined);
      const type = FORMATS.find((item) => MediaRecorder.isTypeSupported(item));
      const recorder = new MediaRecorder(now.stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 64_000 });
      now.recorder = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) now.chunks.push(event.data); };
      recorder.onerror = () => { if (!now.gone) { free(); setPhase("no"); } };
      recorder.onstop = () => {
        free();
        if (now.gone) return;
        const mime = (recorder.mimeType || type || "video/webm").split(";")[0]!;
        const length = (performance.now() - now.began) / 1000;
        if (length < 0.8 || !now.chunks.length) { toast(txNow({ ru: "Запись слишком короткая", en: "Recording is too short", kk: "Жазба тым қысқа" })); close.current(); return; }
        const file = new File(now.chunks, roundName(length, mime), { type: mime });
        if (now.send) { send.current(file); close.current(); return; }
        setClip({ file, url: URL.createObjectURL(file) });
        setPhase("ready");
      };
      recorder.start(1000);
      now.began = performance.now();
      haptic("medium");
      setPhase("rec");
      timer = window.setInterval(() => {
        const passed = (performance.now() - now.began) / 1000;
        setSeconds(Math.min(ROUND_LIMIT, passed));
        if (passed >= ROUND_LIMIT && recorder.state !== "inactive") recorder.stop();
      }, 100);
    }
    void start();
    return () => { now.gone = true; if (now.recorder && now.recorder.state !== "inactive") now.recorder.stop(); free(); };
  }, [back, round]);

  function stop(andSend: boolean) {
    const now = job.current;
    now.send = andSend;
    if (now.recorder && now.recorder.state !== "inactive") now.recorder.stop();
  }
  function again(other = back) { setClip(null); setSeconds(0); setPhase("ask"); setBack(other); setRound((value) => value + 1); }

  return (
    <div className="rn-room" role="dialog" aria-modal="true" aria-label={tx({ ru: "Видеосообщение", en: "Video message", kk: "Бейнехабар" })} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <div className="rn-stage">
        <div className="rn-disc rn-big">
          {phase === "no" ? <p className="rn-note"><CameraOff aria-hidden />{tx({ ru: "Камера или микрофон недоступны. Разрешите доступ в настройках браузера.", en: "The camera or microphone is unavailable. Allow access in the browser settings.", kk: "Камера не микрофон қолжетімсіз. Браузер баптауларында рұқсат беріңіз." })}</p>
            : clip ? <video key="clip" src={clip.url} autoPlay loop playsInline /> : <video key="live" ref={live} muted playsInline data-mirror={back ? undefined : ""} />}
          {phase === "ask" ? <i className="rn-mark"><Spinner /></i> : null}
          <Ring part={phase === "rec" || phase === "ready" ? seconds / ROUND_LIMIT : 0} tone={phase === "rec" ? "rec" : undefined} />
        </div>
        <p className="rn-clock" role="status" data-on={phase === "rec" ? "" : undefined}>{phase === "rec" || phase === "ready" ? `${clock(seconds)} / ${clock(ROUND_LIMIT)}` : phase === "ask" ? tx({ ru: "Включаю камеру…", en: "Starting the camera…", kk: "Камераны қосудамын…" }) : ""}</p>
        <div className="rn-keys">
          <button type="button" className="press" onClick={onClose} aria-label={tx({ ru: "Удалить", en: "Discard", kk: "Жою" })}><Trash2 aria-hidden /></button>
          {phase === "rec" ? <button type="button" className="press" onClick={() => stop(false)} aria-label={tx({ ru: "Остановить и посмотреть", en: "Stop and look", kk: "Тоқтатып қарау" })}><Pause aria-hidden /></button>
            : phase === "ready" ? <button type="button" className="press" onClick={() => again()}>{tx({ ru: "Заново", en: "Again", kk: "Қайта" })}</button>
              : phase === "no" ? <button type="button" className="press" onClick={() => again()}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button> : null}
          {many && phase === "rec" ? <button type="button" className="press" onClick={() => again(!back)} aria-label={tx({ ru: "Другая камера, запись начнётся заново", en: "The other camera, recording starts over", kk: "Басқа камера, жазу қайта басталады" })}><SwitchCamera aria-hidden /></button> : null}
          <button type="button" className="press rn-send" disabled={phase !== "rec" && phase !== "ready"} onClick={() => { if (clip) { onSend(clip.file); onClose(); } else stop(true); }} aria-label={tx({ ru: "Отправить", en: "Send", kk: "Жіберу" })}><ArrowRight aria-hidden /></button>
        </div>
      </div>
    </div>
  );
}
