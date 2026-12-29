import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Download, Mic, Play, Search, Square, Trash2, Upload, X } from "lucide-react";
import { getBearerToken } from "@/lib/auth/client";
import { useTx } from "@/lib/lang";
import type { ReadyVoice, VoiceFormat } from "@/lib/voice-engines";
import { Spinner } from "./spinner";
import { voiceClock } from "./voice-shell";
import { VoicePlayer } from "./voice-player";

/** The pieces every tab of Voice Studio is made of. */
export type Sample = { id: string; name: string; seconds: number; words: string };
export type StudioState = { cloners: string[]; tools: string[]; voices: ReadyVoice[]; samples: Sample[] };
export const card = "rounded-3xl border border-line bg-elev p-4 sm:p-5";
export const area = "w-full resize-y rounded-2xl border border-line bg-bg px-3 py-3 text-base outline-none focus:border-accent";
export const FILE_MAX = 12 * 1024 * 1024;

export function studioHeaders(): Record<string, string> { const token = getBearerToken(); return token ? { authorization: `Bearer ${token}` } : {}; }
export function base64Of(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
}
export function useExplain() {
  const tx = useTx();
  return (code: unknown): string => {
    switch (code) {
      case "invalid": return tx({ ru: "Проверьте запись, текст и галочку согласия.", en: "Check the recording, the text and the consent.", kk: "Жазбаны, мәтінді және келісімді тексеріңіз." });
      case "large": return tx({ ru: "Файл больше 12 МБ.", en: "The file is over 12 MB.", kk: "Файл 12 МБ-тан үлкен." });
      case "reference": return tx({ ru: "Запись не подходит: нужно хотя бы 3 секунды чистой речи без музыки.", en: "The recording does not fit: at least 3 seconds of clear speech without music.", kk: "Жазба жарамайды: кемінде 3 секунд таза сөз керек." });
      case "words": return tx({ ru: "Не удалось разобрать слова в образце. Напишите, что в нём сказано.", en: "The words of the sample were not recognised. Write what is said in it.", kk: "Үлгідегі сөздер танылмады. Онда не айтылғанын жазыңыз." });
      case "full": return tx({ ru: "Можно хранить 12 голосов. Удалите ненужный.", en: "You can keep 12 voices. Delete one you do not need.", kk: "12 дауыс сақтауға болады. Керексізін өшіріңіз." });
      case "missing": return tx({ ru: "Этого голоса уже нет.", en: "This voice is gone.", kk: "Бұл дауыс енді жоқ." });
      case "busy": return tx({ ru: "Студия занята. Попробуйте чуть позже.", en: "The studio is busy. Try a little later.", kk: "Студия бос емес. Кейінірек көріңіз." });
      case "limit": return tx({ ru: "Слишком часто. Подождите несколько минут.", en: "Too often. Wait a few minutes.", kk: "Тым жиі. Бірнеше минут күтіңіз." });
      case "unconfigured": return tx({ ru: "Эта функция сейчас не подключена.", en: "This is not connected now.", kk: "Бұл мүмкіндік қосылмаған." });
      default: return tx({ ru: "Не получилось. Попробуйте ещё раз.", en: "It did not work. Try again.", kk: "Болмады. Қайталап көріңіз." });
    }
  };
}

/** One request at a time, with a way to stop it. */
export function useMaker() {
  const explain = useExplain();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sound, setSound] = useState<{ url: string; name: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => () => { if (sound) URL.revokeObjectURL(sound.url); }, [sound]);
  async function ask(body: () => Promise<Record<string, unknown>> | Record<string, unknown>): Promise<Response | null> {
    if (abort.current) { abort.current.abort(); return null; }
    const own = new AbortController();
    abort.current = own; setBusy(true); setError("");
    try {
      const response = await fetch("/api/voice-studio", { method: "POST", headers: { ...studioHeaders(), "content-type": "application/json" }, signal: own.signal, body: JSON.stringify(await body()) });
      if (!response.ok) { setError(explain((await response.json().catch(() => null) as { code?: unknown } | null)?.code)); return null; }
      return new Response(await response.blob(), { headers: { "content-type": response.headers.get("content-type") ?? "" } });
    } catch { if (!own.signal.aborted) setError(explain("unavailable")); return null; }
    finally { abort.current = null; setBusy(false); }
  }
  async function make(body: Parameters<typeof ask>[0]) {
    setSound(null);
    const answer = await ask(body);
    if (!answer) return;
    const blob = await answer.blob(), kind = blob.type.includes("wav") ? "wav" : blob.type.includes("ogg") ? "ogg" : "mp3";
    setSound({ url: URL.createObjectURL(blob), name: `vvvion-voice.${kind}` });
  }
  return { busy, error, sound, ask, make, stop: () => abort.current?.abort(), clear: () => { setError(""); setSound(null); } };
}
export type Maker = ReturnType<typeof useMaker>;

export function MakeButton({ maker, ready, icon, children, onMake }: { maker: Maker; ready: boolean; icon: ReactNode; children: ReactNode; onMake: () => void }) {
  const tx = useTx();
  return <>
    <button type="button" disabled={!maker.busy && !ready} className="press mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-3 font-semibold text-accent-fg disabled:opacity-40" onClick={() => maker.busy ? maker.stop() : onMake()}>{maker.busy ? <Spinner className="size-[18px]" /> : icon}{maker.busy ? tx({ ru: "Готовим. Остановить", en: "Working. Stop", kk: "Дайындалуда. Тоқтату" }) : children}</button>
    {maker.error ? <p role="alert" className="mt-3 rounded-xl border border-line bg-bg p-3 text-sm text-muted">{maker.error}</p> : null}
  </>;
}
export function Made({ maker }: { maker: Maker }) {
  const tx = useTx();
  if (!maker.sound) return null;
  return <section className={card}><VoicePlayer src={maker.sound.url} name={maker.sound.name} synthetic download={false} /><a href={maker.sound.url} download={maker.sound.name} className="press mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold"><Download size={17} aria-hidden />{tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })} {maker.sound.name.split(".").pop()?.toUpperCase()}</a></section>;
}

/** A recording from the device or right from the microphone. */
export function SoundPick({ file, disabled, hint, onFile }: { file: File | null; disabled?: boolean; hint: string; onFile: (file: File | null) => void }) {
  const tx = useTx();
  const field = useRef<HTMLInputElement>(null), recorder = useRef<MediaRecorder | null>(null);
  const [url, setUrl] = useState(""), [since, setSince] = useState(0), [now, setNow] = useState(0), [problem, setProblem] = useState("");
  useEffect(() => { if (!file) { setUrl(""); return; } const next = URL.createObjectURL(file); setUrl(next); return () => URL.revokeObjectURL(next); }, [file]);
  useEffect(() => () => { recorder.current?.stream.getTracks().forEach((track) => track.stop()); }, []);
  useEffect(() => { if (!since) return; const timer = setInterval(() => { setNow(Date.now()); if (Date.now() - since > 120_000) recorder.current?.stop(); }, 250); return () => clearInterval(timer); }, [since]);
  function take(next: File | undefined) {
    if (!next) return;
    if (next.size > FILE_MAX) { setProblem(tx({ ru: "Файл больше 12 МБ", en: "The file is over 12 MB", kk: "Файл 12 МБ-тан үлкен" })); return; }
    setProblem(""); onFile(next);
  }
  async function record() {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
      const own = new MediaRecorder(stream), parts: Blob[] = [];
      recorder.current = own;
      own.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      own.onstop = () => { stream.getTracks().forEach((track) => track.stop()); setSince(0); const type = own.mimeType || "audio/webm"; take(new File(parts, type.includes("mp4") ? "voice.m4a" : "voice.webm", { type })); };
      own.start(); setNow(Date.now()); setSince(Date.now()); setProblem("");
    } catch { setProblem(tx({ ru: "Разрешите сайту микрофон или выберите готовую запись", en: "Allow the microphone or choose a recording", kk: "Микрофонға рұқсат беріңіз немесе дайын жазбаны таңдаңыз" })); }
  }
  return <div>
    <input ref={field} type="file" accept="audio/*,video/*,.ogg,.opus,.m4a,.flac" className="sr-only" disabled={disabled} onChange={(event) => { take(event.target.files?.[0]); event.target.value = ""; }} />
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={disabled || since > 0} className="press flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-line bg-bg px-3 text-sm font-medium disabled:opacity-40" onClick={() => field.current?.click()}><Upload className="size-5 shrink-0" aria-hidden />{tx({ ru: "Выбрать файл", en: "Choose a file", kk: "Файл таңдау" })}</button>
      <button type="button" disabled={disabled} aria-pressed={since > 0} className={`press flex min-h-14 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-medium tabular-nums disabled:opacity-40 ${since ? "border-danger text-danger" : "border-line bg-bg"}`} onClick={() => void record()}>{since ? <Square className="size-5 shrink-0" aria-hidden /> : <Mic className="size-5 shrink-0" aria-hidden />}{since ? `${tx({ ru: "Готово", en: "Done", kk: "Дайын" })} ${voiceClock((now - since) / 1000)}` : tx({ ru: "Записать", en: "Record", kk: "Жазу" })}</button>
    </div>
    <p className="mt-2 text-xs leading-relaxed text-muted">{hint}</p>
    {problem ? <p role="alert" className="mt-2 text-sm text-danger">{problem}</p> : null}
    {file && url ? <div className="mt-3"><p className="mb-1 flex items-center gap-2 text-sm"><Check className="size-4 shrink-0 text-ok" aria-hidden /><span className="min-w-0 flex-1 truncate">{file.name}</span><button type="button" disabled={disabled} className="press grid size-11 place-items-center text-muted" aria-label={tx({ ru: "Убрать запись", en: "Remove the recording", kk: "Жазбаны алып тастау" })} onClick={() => onFile(null)}><X className="size-4" aria-hidden /></button></p><VoicePlayer src={url} name={file.name} bytes={file.size} download={false} /></div> : null}
  </div>;
}

export function Consent({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  const tx = useTx();
  return <label className="mt-4 flex items-start gap-3 text-xs leading-relaxed text-muted"><input type="checkbox" checked={checked} className="mt-0.5 size-5 shrink-0 accent-current" onChange={(event) => onChange(event.target.checked)} />{tx({ ru: "Это мой голос, или его владелец разрешил им пользоваться. Не выдаю запись за настоящую и никого не обманываю.", en: "This is my voice, or its owner allowed me to use it. I will not pass the result off as real or deceive anyone.", kk: "Бұл менің дауысым немесе иесі рұқсат берген. Жазбаны шынайы деп көрсетпеймін, ешкімді алдамаймын." })}</label>;
}

/** Ready voices and the ones the person keeps, in one list. */
export function VoicePick({ voices, samples, value, onPick, onDrop }: { voices: ReadyVoice[]; samples: Sample[]; value: string; onPick: (id: string) => void; onDrop?: (id: string) => void }) {
  const tx = useTx();
  const [find, setFind] = useState("");
  const player = useRef<HTMLAudioElement | null>(null), made = useRef("");
  const hush = () => { player.current?.pause(); if (made.current) URL.revokeObjectURL(made.current); made.current = ""; };
  useEffect(() => hush, []);
  async function listen(id: string, preview: string) {
    hush();
    let src = preview;
    if (!src) {
      const answer = await fetch("/api/voice-studio", { method: "POST", headers: { ...studioHeaders(), "content-type": "application/json" }, body: JSON.stringify({ mode: "sample", id }) }).catch(() => null);
      if (!answer?.ok) return;
      src = made.current = URL.createObjectURL(await answer.blob());
    }
    player.current = new Audio(src);
    void player.current.play().catch(() => undefined);
  }
  const needle = find.trim().toLowerCase();
  const rows = [...samples.map((item) => ({ id: `own:${item.id}`, name: item.name, note: tx({ ru: "Мой голос", en: "My voice", kk: "Менің дауысым" }), preview: "", own: item.id })), ...voices.map((item) => ({ ...item, own: "" }))].filter((item) => !needle || `${item.name} ${item.note}`.toLowerCase().includes(needle));
  return <>
    {voices.length + samples.length > 8 ? <label className="mb-3 flex min-h-11 items-center gap-2 rounded-2xl bg-bg px-3"><Search className="size-4 text-faint" aria-hidden /><input type="search" className="w-full bg-transparent text-base outline-none" value={find} placeholder={tx({ ru: "Имя, пол, акцент", en: "Name, gender, accent", kk: "Аты, жынысы, акценті" })} onChange={(event) => setFind(event.target.value)} /></label> : null}
    <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto min-[480px]:grid-cols-2" role="radiogroup" aria-label={tx({ ru: "Голос", en: "Voice", kk: "Дауыс" })}>
      {rows.map((item) => <div key={item.id} className={`flex items-center rounded-2xl border ${value === item.id ? "border-accent bg-accent/10" : "border-line bg-bg"}`}>
        <button type="button" role="radio" aria-checked={value === item.id} className="press min-h-14 min-w-0 flex-1 px-3 text-left" onClick={() => onPick(item.id)}><span className="block truncate text-sm font-semibold">{item.name}</span>{item.note ? <span className="block truncate text-xs text-muted">{item.note}</span> : null}</button>
        {item.preview || item.own ? <button type="button" className="press grid size-11 shrink-0 place-items-center text-muted" aria-label={`${tx({ ru: "Послушать", en: "Listen to", kk: "Тыңдау" })}: ${item.name}`} onClick={() => void listen(item.own, item.preview)}><Play className="size-4" aria-hidden /></button> : null}
        {item.own && onDrop ? <button type="button" className="press grid size-11 shrink-0 place-items-center text-muted" aria-label={`${tx({ ru: "Удалить", en: "Delete", kk: "Өшіру" })}: ${item.name}`} onClick={() => onDrop(item.own)}><Trash2 className="size-4" aria-hidden /></button> : null}
      </div>)}
    </div>
  </>;
}
export function Chips<T extends string | number>({ label, items, value, onPick }: { label: string; items: readonly { id: T; name: string }[]; value: T; onPick: (id: T) => void }) {
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={label}><span className="text-muted">{label}</span>{items.map((item) => <button key={item.id} type="button" aria-pressed={value === item.id} className={`press min-h-11 rounded-xl px-3 ${value === item.id ? "bg-accent/15 font-medium text-accent" : "bg-bg text-muted"}`} onClick={() => onPick(item.id)}>{item.name}</button>)}</div>;
}
export const FORMATS: { id: VoiceFormat; name: string }[] = [{ id: "mp3", name: "MP3" }, { id: "wav", name: "WAV" }, { id: "ogg", name: "OGG" }];
