import { useEffect, useRef, useState } from "react";
import { AudioLines, Loader2, Mic, Square, X } from "lucide-react";
import { toast } from "sonner";
import { useLang } from "@/lib/lang";
import { cn } from "@/lib/utils";

const MAX_MS = 90_000;
const MAX_BYTES = 8_000_000;

const COPY = {
  ru: {
    start: "Диктовать текст", hold: "Диктовать текст. Удержите для разговора",
    request: "Подключение микрофона", stop: "Закончить диктовку", work: "Расшифровываю запись",
    cancel: "Отменить диктовку", call: "Голосовой разговор", unavailable: "Расшифровка сейчас недоступна",
    noSpeechModel: "Расшифровка ещё не подключена", noBrowser: "В этом браузере нет микрофона",
    denied: "Нет доступа к микрофону", missing: "Микрофон не найден", failed: "Не удалось включить микрофон",
    tooShort: "Запись слишком короткая", tooLong: "Запись слишком длинная", noWords: "В записи не разобрать слов",
    transcribeError: "Не удалось расшифровать запись", timeout: "Расшифровка не успела завершиться",
  },
  en: {
    start: "Dictate text", hold: "Dictate text. Hold for voice conversation",
    request: "Connecting microphone", stop: "Finish dictation", work: "Transcribing recording",
    cancel: "Cancel dictation", call: "Voice conversation", unavailable: "Transcription is unavailable",
    noSpeechModel: "Transcription is not configured", noBrowser: "This browser cannot access a microphone",
    denied: "Microphone access was denied", missing: "No microphone found", failed: "Could not start microphone",
    tooShort: "Recording is too short", tooLong: "Recording is too long", noWords: "No speech detected",
    transcribeError: "Could not transcribe recording", timeout: "Transcription timed out",
  },
  kk: {
    start: "Мәтінді дауыспен енгізу", hold: "Мәтінді дауыспен енгізу. Сөйлесу үшін басып тұрыңыз",
    request: "Микрофон қосылуда", stop: "Диктовканы аяқтау", work: "Жазба мәтінге айналуда",
    cancel: "Диктовканы тоқтату", call: "Дауыстық сөйлесу", unavailable: "Мәтінге айналдыру қолжетімсіз",
    noSpeechModel: "Мәтінге айналдыру әлі бапталмаған", noBrowser: "Бұл браузерде микрофон қолжетімсіз",
    denied: "Микрофонға рұқсат берілмеген", missing: "Микрофон табылмады", failed: "Микрофонды қосу мүмкін болмады",
    tooShort: "Жазба тым қысқа", tooLong: "Жазба тым ұзын", noWords: "Жазбадан сөздер анықталмады",
    transcribeError: "Жазбаны мәтінге айналдыру мүмкін болмады", timeout: "Мәтінге айналдыру уақыты аяқталды",
  },
} as const;

function mimeType(): string {
  return ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]
    .find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function dictationFilename(type: string): string {
  return type.includes("ogg") ? "dictation.ogg"
    : type.includes("mp4") ? "dictation.m4a"
    : "dictation.webm";
}

function appendDictation(draft: string, said: string): string {
  const phrase = said.replace(/\s+/g, " ").trim();
  if (!phrase) return draft;
  return draft + (draft && !/\s$/.test(draft) ? " " : "") + phrase;
}

type Phase = "idle" | "request" | "rec" | "work";

export function MicButton({
  value,
  onChange,
  onBusy,
  disabled,
  className,
  circle,
  onCall,
}: {
  value: string;
  onChange: (value: string) => void;
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
  className?: string;
  circle?: boolean;
  onCall?: () => void;
}) {
  const copy = COPY[useLang()];
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hold = useRef(0);
  const held = useRef(false);
  const skipClick = useRef(false);
  const [armed, setArmed] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const phaseRef = useRef<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const tickRef = useRef(0);
  const capRef = useRef(0);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onBusyRef = useRef(onBusy);
  const disabledRef = useRef(disabled);
  valueRef.current = value;
  onChangeRef.current = onChange;
  onBusyRef.current = onBusy;
  disabledRef.current = disabled;

  function transition(next: Phase) {
    const wasBusy = phaseRef.current !== "idle";
    phaseRef.current = next;
    setPhase(next);
    const busy = next !== "idle";
    if (wasBusy !== busy) onBusyRef.current?.(busy);
  }

  function release() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function clearTimers() {
    window.clearInterval(tickRef.current);
    window.clearTimeout(capRef.current);
    window.clearTimeout(hold.current);
  }

  function dispose() {
    clearTimers();
    requestRef.current?.abort();
    requestRef.current = null;
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try { if (rec.state !== "inactive") rec.stop(); } catch { /* recorder already ended */ }
    }
    release();
  }

  function cancel() {
    dispose();
    transition("idle");
    setSeconds(0);
  }

  useEffect(() => {
    const resize = () => {
      if (phaseRef.current !== "idle" && !buttonRef.current?.getClientRects().length) cancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phaseRef.current !== "idle") {
        event.stopPropagation();
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", escape, true);
      dispose();
      if (phaseRef.current !== "idle") onBusyRef.current?.(false);
      phaseRef.current = "idle";
    };
  // Lifecycle listeners read refs rather than captured draft/recorder state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (disabled && phaseRef.current !== "idle") cancel();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  function stop() {
    clearTimers();
    const rec = recRef.current;
    if (!rec || rec.state === "inactive") { cancel(); return; }
    transition("work");
    try { rec.stop(); } catch { cancel(); }
    // Stop capture immediately, even before the recorder's queued stop event.
    release();
  }

  async function upload(blob: Blob, controller: AbortController) {
    try {
      if (requestRef.current !== controller || controller.signal.aborted) return;
      if (blob.size < 400) { toast.error(copy.tooShort); return; }
      if (blob.size > MAX_BYTES) { toast.error(copy.tooLong); return; }
      const body = new FormData();
      const type = blob.type || "audio/webm";
      body.set("file", new File([blob], dictationFilename(type), { type }));
      const response = await fetch("/api/transcribe", {
        method: "POST", credentials: "same-origin", body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
      });
      if (requestRef.current !== controller || controller.signal.aborted) return;
      const data = await response.json().catch(() => ({})) as { text?: unknown };
      if (requestRef.current !== controller || controller.signal.aborted) return;
      if (!response.ok) {
        toast.error(response.status === 422 ? copy.noWords
          : response.status === 413 ? copy.tooLong
          : response.status === 503 ? copy.noSpeechModel
          : response.status === 504 ? copy.timeout : copy.transcribeError);
        return;
      }
      const text = typeof data.text === "string" ? data.text.trim() : "";
      if (!text) { toast.error(copy.noWords); return; }
      // Keep any edits made while the recording was being captured or transcribed.
      onChangeRef.current(appendDictation(valueRef.current, text));
    } catch (error) {
      if (requestRef.current === controller && !controller.signal.aborted)
        toast.error(error instanceof DOMException && error.name === "TimeoutError" ? copy.timeout : copy.transcribeError);
    } finally {
      if (requestRef.current === controller) cancel();
    }
  }

  async function start() {
    if (phaseRef.current !== "idle" || disabledRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error(copy.noBrowser); return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    transition("request");
    try {
      const status = await fetch("/api/transcribe", {
        credentials: "same-origin", cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      const info = await status.json().catch(() => ({})) as { ready?: boolean };
      if (requestRef.current !== controller || controller.signal.aborted) return;
      if (!status.ok || !info.ready) {
        toast.error(status.ok ? copy.noSpeechModel : copy.unavailable);
        cancel();
        return;
      }
    } catch {
      if (requestRef.current === controller && !controller.signal.aborted) {
        toast.error(copy.unavailable);
        cancel();
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Permission can be granted after cancel, navigation or another recording.
      if (requestRef.current !== controller || controller.signal.aborted || disabledRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        if (requestRef.current === controller) cancel();
        return;
      }
      streamRef.current = stream;
      const mime = mimeType();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined);
      recRef.current = rec;
      const chunks: Blob[] = [];
      let bytes = 0;
      rec.ondataavailable = (event) => {
        if (requestRef.current !== controller || !event.data.size) return;
        chunks.push(event.data);
        bytes += event.data.size;
        if (bytes > MAX_BYTES) { toast.error(copy.tooLong); cancel(); }
      };
      rec.onstop = () => {
        if (requestRef.current !== controller) return;
        clearTimers();
        release();
        transition("work");
        void upload(new Blob(chunks, { type: rec.mimeType || chunks[0]?.type || "audio/webm" }), controller);
      };
      rec.onerror = () => {
        if (requestRef.current === controller) { toast.error(copy.failed); cancel(); }
      };
      rec.start(250);
      transition("rec");
      setSeconds(0);
      tickRef.current = window.setInterval(() => setSeconds((n) => n + 1), 1000);
      capRef.current = window.setTimeout(() => {
        if (recRef.current === rec && rec.state === "recording") stop();
      }, MAX_MS);
    } catch (err) {
      if (requestRef.current !== controller || controller.signal.aborted) return;
      const name = err instanceof DOMException ? err.name : "";
      toast.error(name === "NotAllowedError" || name === "SecurityError" ? copy.denied
        : name === "NotFoundError" || name === "OverconstrainedError" ? copy.missing : copy.failed);
      cancel();
    }
  }

  const label = armed ? copy.call : phase === "request" ? copy.request
    : phase === "rec" ? copy.stop : phase === "work" ? copy.work : onCall ? copy.hold : copy.start;
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="inline-flex shrink-0 items-center gap-1" data-dictation={phase}>
      <button
        ref={buttonRef}
        type="button"
        className={cn(
          "mic-btn press relative inline-flex items-center justify-center",
          circle ? "size-11 rounded-full border border-line text-muted" : "size-11 rounded-2xl border border-transparent text-muted hover:bg-subtle",
          phase === "rec" && "border-accent bg-accent/15 text-accent",
          (phase === "work" || phase === "request") && "border-accent text-accent",
          armed && "border-accent text-accent",
          className,
        )}
        aria-label={label}
        title={label}
        style={{ touchAction: "manipulation" }}
        aria-pressed={phase === "rec" || armed}
        aria-busy={phase === "request" || phase === "work"}
        disabled={disabled || phase === "request" || phase === "work"}
        onPointerDown={(event) => {
          if (!onCall || disabled || phaseRef.current !== "idle" || event.button !== 0) return;
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* optional */ }
          held.current = false;
          window.clearTimeout(hold.current);
          hold.current = window.setTimeout(() => { held.current = true; setArmed(true); }, 380);
        }}
        onPointerUp={() => {
          window.clearTimeout(hold.current);
          if (!held.current) return;
          held.current = false;
          skipClick.current = true;
          window.setTimeout(() => { skipClick.current = false; }, 0);
          setArmed(false);
          onCall?.();
        }}
        onPointerCancel={() => {
          window.clearTimeout(hold.current);
          held.current = false;
          setArmed(false);
        }}
        onClick={() => {
          if (skipClick.current) { skipClick.current = false; return; }
          if (held.current || armed) return;
          if (phaseRef.current === "rec") stop();
          else void start();
        }}
      >
        {armed ? <AudioLines className="size-5" strokeWidth={1.75} aria-hidden />
          : phase === "rec" ? <Square className="size-3.5 fill-current motion-safe:animate-pulse" aria-hidden />
          : phase === "request" || phase === "work" ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
          : <Mic className="size-5" strokeWidth={1.75} aria-hidden />}
      </button>
      {phase !== "idle" && (
        <>
          {phase === "rec" && <span aria-hidden className="text-xs tabular-nums text-accent">{clock}</span>}
          <button type="button" className="press inline-grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-subtle" aria-label={copy.cancel} title={copy.cancel} onClick={cancel}>
            <X className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
          <span role="status" className="sr-only">{label}</span>
        </>
      )}
    </div>
  );
}
