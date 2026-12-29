import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Mic2, Play, Search } from "lucide-react";
import { useLang, useTx } from "@/lib/lang";
import { SPEAK_MAX, SPEEDS, type ReadyVoice } from "@/lib/voice-engines";
import { Spinner } from "./spinner";
import { VoicePlayer } from "./voice-player";

/** Text to speech with a voice that is already there. */
export function ReadyVoices({ voices, headers, explain }: { voices: ReadyVoice[]; headers: () => Record<string, string>; explain: (code: unknown) => string }) {
  const tx = useTx(), lang = useLang();
  const [voice, setVoice] = useState(voices[0]?.id ?? "");
  const [text, setText] = useState("");
  const [speed, setSpeed] = useState<number>(1);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const abort = useRef<AbortController | null>(null);
  const sample = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => { abort.current?.abort(); sample.current?.pause(); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result); }, [result]);
  const shown = useMemo(() => { const needle = find.trim().toLowerCase(); return needle ? voices.filter((item) => `${item.name} ${item.note}`.toLowerCase().includes(needle)) : voices; }, [voices, find]);
  async function speak() {
    if (abort.current) { abort.current.abort(); return; }
    const own = new AbortController();
    abort.current = own;
    setBusy(true); setError(""); setResult("");
    try {
      const res = await fetch("/api/voice-studio", { method: "POST", headers: { ...headers(), "content-type": "application/json" }, signal: own.signal, body: JSON.stringify({ mode: "speak", voice, text, speed }) });
      if (!res.ok) { setError(explain((await res.json().catch(() => ({})) as { code?: unknown }).code)); return; }
      const blob = await res.blob();
      if (!own.signal.aborted) setResult(URL.createObjectURL(blob));
    } catch { if (!own.signal.aborted) setError(explain("unavailable")); }
    finally { abort.current = null; setBusy(false); }
  }
  const card = "rounded-3xl border border-line bg-elev p-4 sm:p-5";
  return (
    <>
      <section className={card}>
        <h2 className="mb-3 font-semibold">{tx({ ru: "Голос", en: "Voice", kk: "Дауыс" })}</h2>
        {voices.length > 8 ? <label className="mb-3 flex min-h-11 items-center gap-2 rounded-2xl bg-bg px-3"><Search className="size-4 text-faint" aria-hidden /><input type="search" className="w-full bg-transparent text-base outline-none" value={find} placeholder={tx({ ru: "Имя, пол, акцент", en: "Name, gender, accent", kk: "Аты, жынысы, акцент" })} aria-label={tx({ ru: "Найти голос", en: "Find a voice", kk: "Дауысты табу" })} onChange={(event) => setFind(event.target.value)} /></label> : null}
        <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto min-[480px]:grid-cols-2" role="radiogroup" aria-label={tx({ ru: "Голос", en: "Voice", kk: "Дауыс" })}>
          {shown.map((item) => (
            <div key={item.id} className={`flex items-center rounded-2xl border ${voice === item.id ? "border-accent bg-accent/10" : "border-line bg-bg"}`}>
              <button type="button" role="radio" aria-checked={voice === item.id} className="press min-h-14 min-w-0 flex-1 px-3 text-left" onClick={() => setVoice(item.id)}><span className="block truncate text-sm font-semibold capitalize">{item.name}</span>{item.note ? <span className="block truncate text-xs text-muted">{item.note}</span> : null}</button>
              {item.preview ? <button type="button" className="press grid size-11 shrink-0 place-items-center text-muted" aria-label={`${tx({ ru: "Послушать", en: "Listen to", kk: "Тыңдау" })}: ${item.name}`} onClick={() => { sample.current?.pause(); sample.current = new Audio(item.preview); void sample.current.play().catch(() => undefined); }}><Play className="size-4" /></button> : null}
            </div>
          ))}
        </div>
      </section>
      <section className={card}>
        <div className="mb-3 flex justify-between gap-2"><h2 className="font-semibold">{tx({ ru: "Текст", en: "Text", kk: "Мәтін" })}</h2><span className="text-xs text-muted tabular-nums">{text.length}/{SPEAK_MAX}</span></div>
        <textarea rows={6} maxLength={SPEAK_MAX} value={text} disabled={busy} aria-label={tx({ ru: "Текст для озвучки", en: "Text to speak", kk: "Дыбысталатын мәтін" })} placeholder={tx({ ru: "Что произнести", en: "What to say", kk: "Не айту керек" })} className="w-full resize-y rounded-2xl border border-line bg-bg px-3 py-3 text-base outline-none focus:border-accent" onChange={(event) => setText(event.target.value)} />
        {voice.startsWith("site:") ? null : <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">{tx({ ru: "Скорость", en: "Speed", kk: "Жылдамдық" })}</span>{SPEEDS.map((item) => <button key={item} type="button" aria-pressed={speed === item} className={`press min-h-11 rounded-xl border px-3 tabular-nums ${speed === item ? "border-accent bg-accent/10" : "border-line"}`} onClick={() => setSpeed(item)}>{item.toLocaleString(lang)}×</button>)}</div>}
        <button type="button" disabled={!busy && (!voice || text.trim().length < 2)} className="press mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-3 font-semibold text-accent-fg disabled:opacity-40" onClick={() => void speak()}>{busy ? <Spinner className="size-[18px]" /> : <Mic2 size={18} aria-hidden />}{busy ? tx({ ru: "Озвучиваем, нажмите для отмены", en: "Speaking, tap to cancel", kk: "Дыбысталуда, бас тарту үшін басыңыз" }) : tx({ ru: "Озвучить", en: "Speak", kk: "Дыбыстау" })}</button>
        {error ? <p role="alert" className="mt-3 rounded-xl border border-line bg-bg p-3 text-sm text-muted">{error}</p> : null}
      </section>
      {result ? <section className={card}><VoicePlayer src={result} name="vvvion-voice.mp3" synthetic download={false} /><a href={result} download="vvvion-voice.mp3" className="press mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold"><Download size={17} aria-hidden />{tx({ ru: "Скачать MP3", en: "Download MP3", kk: "MP3 жүктеу" })}</a></section> : null}
    </>
  );
}
