import { Spinner } from "./spinner";
import { VoicePlayer } from "./voice-player";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  AudioLines,
  Check,
  Sparkles,
  Download,
  Mic2,
  Upload,
  X,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useLang } from "@/lib/lang";
import { getBearerToken } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { normalizeVoiceReference } from "@/lib/voice-reference";
import { MAX_REFERENCE_BYTES, MAX_TEXT } from "@/lib/voice-studio";
import type { ReadyVoice } from "@/lib/voice-engines";
import { ReadyVoices } from "./voice-ready";

type Cloner = "elevenlabs" | "fish" | "qwen-cloud" | "qwen";
const CLONERS: readonly Cloner[] = ["elevenlabs", "fish", "qwen-cloud", "qwen"];
const CLONER_NAMES: Record<Cloner, string> = { elevenlabs: "ElevenLabs", fish: "Fish Audio", "qwen-cloud": "Qwen · API", qwen: "Qwen3-TTS · Local" };

const copy = {
  ru: {
    subtitle: "Превратите текст в речь с тембром вашего голосового образца.",
    ref: "01 · Образец голоса",
    pick: "Выберите запись",
    hint: "3–30 секунд чистой речи · WAV, MP3, OGG · до 4 МБ",
    transcript: "Текст образца (необязательно)",
    transcriptHint: "Что сказано в записи",
    text: "02 · Текст для синтеза",
    placeholder: "Напишите, что должен произнести голос…",
    consent:
      "Это мой голос или у меня есть явное разрешение владельца. Не использую синтез для обмана или выдачи себя за другого.",
    generate: "Создать аудио",
    generating: "Создаём голос…",
    stop: "Отменить",
    result: "03 · Результат",
    download: "Скачать OGG",
    synthetic: "Синтетическое аудио · Opus",
    guest: "Войдите, чтобы открыть студию.",
    login: "Войти",
    blocked: "Доступ ограничен.",
    unconfigured: "Студия пока не подключена к голосовой модели.",
    unavailable: "Не удалось создать аудио. Попробуйте позже.",
    invalid: "Проверьте формат и длину записи, текст и разрешение.",
    large: "Файл слишком большой. Максимум 4 МБ.",
    reference: "Запись не подходит. Нужны 3–30 секунд чистой речи.",
    busy: "Студия занята. Попробуйте чуть позже.",
    limit: "Лимит: 3 запроса за 10 минут. Попробуйте позже.",
    loading: "Проверяем доступ…",
    retry: "Проверить снова",
    privacy:
      "Образец передаётся голосовому движку только для синтеза. VVVion не сохраняет файл или результат на диске.",
  },
  en: {
    subtitle: "Turn text into speech in the timbre of your voice sample.",
    ref: "01 · Voice reference",
    pick: "Choose recording",
    hint: "3–30 seconds of clear speech · WAV, MP3, OGG · up to 4 MB",
    transcript: "Reference transcript (optional)",
    transcriptHint: "What is said in the recording",
    text: "02 · Synthesis text",
    placeholder: "Write what the voice should say…",
    consent:
      "This is my voice or I have the speaker’s explicit permission. I won’t use synthesis to deceive or impersonate others.",
    generate: "Generate audio",
    generating: "Creating voice…",
    stop: "Cancel",
    result: "03 · Result",
    download: "Download OGG",
    synthetic: "Synthetic audio · Opus",
    guest: "Sign in to open the studio.",
    login: "Sign in",
    blocked: "Access restricted.",
    unconfigured: "The voice engine is not connected yet.",
    unavailable: "Could not generate audio. Try again later.",
    invalid: "Check the recording, text and permission.",
    large: "File too large. Maximum 4 MB.",
    reference: "Invalid recording. Use 3–30 seconds of clear speech.",
    busy: "Studio is busy. Try again shortly.",
    limit: "Limit: 3 requests per 10 minutes. Try later.",
    loading: "Checking access…",
    retry: "Check again",
    privacy:
      "Your sample is sent to the voice engine only for synthesis. VVVion does not save the recording or result to your disk.",
  },
  kk: {
    subtitle: "Мәтінді дауыс үлгісінің тембрімен дыбыстаңыз.",
    ref: "01 · Дауыс үлгісі",
    pick: "Жазбаны таңдаңыз",
    hint: "3–30 секунд таза дауыс · WAV, MP3, OGG · 4 МБ дейін",
    transcript: "Үлгі мәтіні (міндетті емес)",
    transcriptHint: "Жазбада не айтылған",
    text: "02 · Синтез мәтіні",
    placeholder: "Дауыс айтуы тиіс мәтінді жазыңыз…",
    consent:
      "Бұл менің дауысым немесе иесінің нақты рұқсаты бар. Алдау немесе басқа адам болып көріну үшін қолданбаймын.",
    generate: "Аудио жасау",
    generating: "Дауыс жасалуда…",
    stop: "Бас тарту",
    result: "03 · Нәтиже",
    download: "OGG жүктеу",
    synthetic: "Синтетикалық аудио · Opus",
    guest: "Студияны ашу үшін кіріңіз.",
    login: "Кіру",
    blocked: "Қолжетімділік шектеулі.",
    unconfigured: "Дауыс моделі әлі қосылмаған.",
    unavailable: "Аудио жасалмады. Кейін қайталаңыз.",
    invalid: "Жазбаны, мәтінді және рұқсатты тексеріңіз.",
    large: "Файл тым үлкен. Ең көбі 4 МБ.",
    reference: "3–30 секунд таза дауыс қажет.",
    busy: "Студия бос емес. Кейін қайталаңыз.",
    limit: "10 минутта 3 сұрау. Кейін қайталаңыз.",
    loading: "Қолжетімділік тексерілуде…",
    retry: "Қайталау",
    privacy:
      "Үлгі тек синтез үшін қозғалтқышқа жіберіледі. VVVion жазбаны немесе нәтижені дискіге сақтамайды.",
  },
};
type ErrorCode =
  | "guest"
  | "blocked"
  | "unconfigured"
  | "unavailable"
  | "invalid"
  | "large"
  | "reference"
  | "busy"
  | "limit";
const errors = new Set([
  "guest",
  "blocked",
  "unconfigured",
  "unavailable",
  "invalid",
  "large",
  "reference",
  "busy",
  "limit",
]);
function getCode(value: unknown): ErrorCode {
  return typeof value === "string" && errors.has(value) ? (value as ErrorCode) : "unavailable";
}
function authHeaders(): Record<string, string> {
  const token = getBearerToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}
const card = "rounded-3xl border border-line bg-elev p-4 sm:p-5";
const input =
  "w-full resize-y rounded-2xl border border-line bg-bg px-3 py-3 text-base outline-none focus:border-accent";
function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
export function VoiceStudio({ onBack }: { onBack: () => void }) {
  const { user, isPending } = useCurrentUserState();
  return <VoiceStudioBody key={user?.id ?? "guest"} onBack={onBack} pending={isPending} />;
}
function VoiceStudioBody({ onBack, pending }: { onBack: () => void; pending: boolean }) {
  const lang = useLang(),
    t = copy[lang];
  const [providers, setProviders] = useState<Record<Cloner, boolean>>({ elevenlabs: false, qwen: false, fish: false, "qwen-cloud": false });
  const [voices, setVoices] = useState<ReadyVoice[]>([]);
  const [mode, setMode] = useState<"ready" | "clone">("ready");
  const [resultName, setResultName] = useState("vvvion-voice.ogg");
  const [provider, setProvider] = useState<Cloner>("qwen");
  const [access, setAccess] = useState<ErrorCode | "allowed" | "loading">("loading");
  const [attempt, setAttempt] = useState(0),
    [file, setFile] = useState<File | null>(null),
    [text, setText] = useState(""),
    [transcript, setTranscript] = useState("");
  const [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<ErrorCode | null>(null),
    [result, setResult] = useState<Blob | null>(null);
  const referenceUrl = useObjectUrl(file),
    resultUrl = useObjectUrl(result),
    controller = useRef<AbortController | null>(null),
    fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pending) return;
    const c = new AbortController();
    void fetch("/api/voice-studio", { cache: "no-store", signal: c.signal, headers: authHeaders() })
      .then(async (r) => {
        const data = await r.json();
        if (!c.signal.aborted) {
          if (r.ok) {
            const p = {
              elevenlabs: data.providers?.elevenlabs === true,
              qwen: data.providers?.qwen === true,
              fish: data.providers?.fish === true,
              "qwen-cloud": data.providers?.["qwen-cloud"] === true,
            };
            setProviders(p);
            setProvider(CLONERS.find((item) => p[item]) ?? "qwen");
            const ready: ReadyVoice[] = Array.isArray(data.voices) ? data.voices : [];
            setVoices(ready);
            setMode(ready.length || !CLONERS.some((item) => p[item]) ? "ready" : "clone");
            setAccess("allowed");
          } else setAccess(getCode(data.code));
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setAccess("unavailable");
      });
    return () => c.abort();
  }, [pending, attempt]);
  useEffect(() => () => controller.current?.abort(), []);
  function select(f: File | undefined) {
    setResult(null);
    setConsent(false);
    if (!f) return;
    if (f.size > MAX_REFERENCE_BYTES) {
      setError("large");
      setFile(null);
      return;
    }
    if (!/\.(wav|mp3|ogg|opus)$/i.test(f.name)) {
      setError("invalid");
      setFile(null);
      return;
    }
    setFile(f);
    setError(null);
  }
  async function generate() {
    if (!file || !text.trim() || !consent || controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const source =
        provider !== "qwen"
          ? new Blob([await normalizeVoiceReference(file)], { type: "audio/wav" })
          : file;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(source);
      });
      if (c.signal.aborted) return;
      const r = await fetch("/api/voice-studio", {
        method: "POST",
        headers: { ...authHeaders(), "content-type": "application/json" },
        signal: c.signal,
        body: JSON.stringify({
          reference: dataUrl.split(",")[1],
          text,
          transcript,
          consent,
          provider,
        }),
      });
      if (!r.ok) {
        setError(getCode((await r.json().catch(() => ({}))).code));
        return;
      }
      const blob = await r.blob();
      if (!c.signal.aborted) { setResultName(blob.type === "audio/mpeg" ? "vvvion-voice.mp3" : "vvvion-voice.ogg"); setResult(blob); }
    } catch (e) {
      if (!c.signal.aborted)
        setError(e instanceof Error && e.message === "reference" ? "reference" : "unavailable");
    } finally {
      if (controller.current === c) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="h-full overflow-y-auto px-4 pb-8 pt-4 text-fg">
      <div className="mx-auto max-w-3xl space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-11 items-center gap-2 text-sm text-muted"
        >
          <ChevronLeft size={20} />
          {lang === "ru" ? "Сервисы" : lang === "kk" ? "Сервистер" : "Services"}
        </button>
        <header className="relative overflow-hidden rounded-[2rem] border border-[#8b7cf6]/30 bg-[#171322] px-5 py-7 text-white sm:px-8">
          <div className="absolute -right-8 -top-16 size-56 rounded-full bg-[#9580ef]/15 blur-3xl" />
          <div className="relative flex items-center justify-between">
            <AudioLines className="size-10 text-[#c6b7ff]" strokeWidth={1.5} />
            <span className="flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-xs text-[#d6caff]">
              <Sparkles size={14} />{" "}
              {lang === "ru" ? "Бесплатно" : lang === "kk" ? "Тегін" : "Free"}
            </span>
          </div>
          <h1 className="relative mt-5 text-3xl font-semibold tracking-tight">Voice Studio</h1>
          <p className="relative mt-2 max-w-md text-sm leading-relaxed text-white/70">
            {t.subtitle}
          </p>
        </header>
        {access !== "allowed" ? (
          <section className={card}>
            <p role="status" className="text-sm text-muted">
              {t[access]}
            </p>
            <div className="mt-4 flex gap-2">
              {access === "guest" ? (
                <Link
                  to="/login"
                  className="rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-on-accent"
                >
                  {t.login}
                </Link>
              ) : access !== "loading" ? (
                <button
                  onClick={() => {
                    setAccess("loading");
                    setAttempt((x) => x + 1);
                  }}
                  className="rounded-xl border border-line px-4 py-3 text-sm"
                >
                  {t.retry}
                </button>
              ) : null}
            </div>
          </section>
        ) : (
          <>
            <div role="group" aria-label={lang === "ru" ? "Чей голос" : lang === "kk" ? "Кімнің дауысы" : "Whose voice"} className="grid grid-cols-2 gap-1 rounded-2xl bg-subtle p-1">
              {(["ready", "clone"] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item} className={`press min-h-11 rounded-xl text-sm font-medium ${mode === item ? "bg-elev text-fg shadow-sm" : "text-muted"}`} onClick={() => setMode(item)}>{item === "ready" ? (lang === "ru" ? "Готовые голоса" : lang === "kk" ? "Дайын дауыстар" : "Ready voices") : lang === "ru" ? "Мой голос" : lang === "kk" ? "Менің дауысым" : "My voice"}</button>)}
            </div>
            {mode === "ready" ? voices.length ? <ReadyVoices voices={voices} headers={authHeaders} explain={(code) => getCode(code) === "limit" ? (lang === "ru" ? "Слишком много озвучек подряд. Подождите 10 минут." : lang === "kk" ? "Тым жиі. 10 минут күтіңіз." : "Too many in a row. Wait 10 minutes.") : t[getCode(code)]} />
              : <section className={card}><p className="text-sm text-muted">{lang === "ru" ? "Готовых голосов пока нет: администратор ещё не подключил движок." : lang === "kk" ? "Дайын дауыстар әзірге жоқ: әкімші қозғалтқышты қоспаған." : "No ready voices yet: the administrator has not connected an engine."}</p></section> : <>
            <section className={card}>
              <h2 className="mb-3 font-semibold">
                {lang === "ru" ? "Движок" : lang === "kk" ? "Дауыс моделі" : "Engine"}
              </h2>
              <div className="grid grid-cols-2 min-[480px]:grid-cols-3 gap-2">
                {CLONERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={provider === p}
                    disabled={busy || !providers[p]}
                    onClick={() => {
                      setProvider(p);
                      setConsent(false);
                      setResult(null);
                      setError(null);
                    }}
                    className={`min-h-16 rounded-2xl border p-3 text-left ${provider === p ? "border-accent bg-accent/10" : "border-line bg-bg"} disabled:opacity-50`}
                  >
                    <span className="block text-sm font-semibold">
                      {CLONER_NAMES[p]}
                    </span>
                    <span className="block text-xs text-muted mt-1">
                      {providers[p]
                        ? lang === "ru"
                          ? "Доступен"
                          : lang === "kk"
                            ? "Қолжетімді"
                            : "Available"
                        : lang === "ru"
                          ? "Не подключён"
                          : lang === "kk"
                            ? "Қосылмаған"
                            : "Not connected"}
                    </span>
                  </button>
                ))}
              </div>
              {!providers.qwen && !providers.fish && !providers["qwen-cloud"] && (
                <p className="mt-3 text-sm text-muted">{t.unconfigured}</p>
              )}
            </section>
            <section className={card}>
              <h2 className="mb-3 font-semibold">{t.ref}</h2>
              <input
                ref={fileInput}
                type="file"
                accept=".wav,.mp3,.ogg,.opus,audio/wav,audio/mpeg,audio/ogg"
                className="sr-only"
                disabled={busy}
                onChange={(e) => {
                  select(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line bg-bg p-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  className="flex min-h-14 flex-1 items-center gap-3 text-left min-w-0"
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
                    {file ? <Check size={21} /> : <Upload size={21} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">
                      {file?.name || t.pick}
                    </span>
                    <span className="mt-1 block text-xs text-muted">{t.hint}</span>
                  </span>
                </button>
                {file && (
                  <button
                    type="button"
                    aria-label="Remove recording"
                    disabled={busy}
                    onClick={() => {
                      setFile(null);
                      setResult(null);
                      setConsent(false);
                    }}
                    className="grid size-10 shrink-0 place-items-center rounded-xl text-muted"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
              {referenceUrl && <div className="mt-3"><VoicePlayer src={referenceUrl} name={file?.name || "reference.ogg"} bytes={file?.size} title={lang === "ru" ? "Образец голоса" : lang === "kk" ? "Дауыс үлгісі" : "Voice reference"} download={false} /></div>}
              <label className="mt-4 block text-sm text-muted">
                {provider === "fish"
                  ? lang === "ru"
                    ? "Точный текст образца (обязательно для Fish)"
                    : lang === "kk"
                      ? "Үлгінің нақты мәтіні (Fish үшін міндетті)"
                      : "Exact reference transcript (required for Fish)"
                  : t.transcript}
                <textarea
                  disabled={busy}
                  className={`${input} mt-2`}
                  rows={2}
                  value={transcript}
                  maxLength={1000}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder={t.transcriptHint}
                />
              </label>
            </section>
            <section className={card}>
              <div className="mb-3 flex justify-between gap-2">
                <h2 className="font-semibold">{t.text}</h2>
                <span className="text-xs text-muted tabular-nums">
                  {text.length}/{MAX_TEXT}
                </span>
              </div>
              <textarea
                aria-label={t.text}
                disabled={busy}
                className={input}
                rows={5}
                maxLength={MAX_TEXT}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t.placeholder}
              />
              <label className="mt-4 flex items-start gap-3 text-xs leading-relaxed text-muted">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-1 size-5 shrink-0 accent-[#8b7cf6]"
                />
                {t.consent}
              </label>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                {t.privacy}{" "}
                {lang === "ru"
                  ? "До 3 запросов за 10 минут."
                  : lang === "kk"
                    ? "10 минутта 3 сұрауға дейін."
                    : "Up to 3 requests per 10 minutes."}
                {provider === "qwen-cloud" && (
                  <>
                    {" "}
                    {lang === "ru"
                      ? "Alibaba Cloud получит образец и текст; после синтеза запрашиваем удаление временной модели."
                      : lang === "kk"
                        ? "Alibaba Cloud үлгі мен мәтінді алады; синтезден кейін уақытша модельді жою сұралады."
                        : "Alibaba Cloud receives the reference and text; temporary voice deletion is attempted after synthesis."}
                  </>
                )}
                {provider === "elevenlabs" && (lang === "ru" ? " ElevenLabs получит образец и текст; временный голос удаляется сразу после ответа." : lang === "kk" ? " ElevenLabs үлгі мен мәтінді алады; уақытша дауыс жауаптан кейін бірден жойылады." : " ElevenLabs receives the sample and the text; the temporary voice is deleted right after the answer.")}
                {provider === "fish" && (
                  <>
                    {" "}
                    {lang === "ru"
                      ? "Fish Audio получает запись и текст; условия обработки:"
                      : lang === "kk"
                        ? "Fish Audio жазба мен мәтінді алады; шарттар:"
                        : "Fish Audio receives the recording and text; see its"}{" "}
                    <a
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                      href="https://fish.audio/privacy/"
                    >
                      Fish Audio Privacy Policy
                    </a>
                    .
                  </>
                )}
              </p>
              <button
                type="button"
                disabled={
                  !busy &&
                  (!file ||
                    !text.trim() ||
                    !consent ||
                    !providers[provider] ||
                    (provider === "fish" && !transcript.trim()))
                }
                onClick={busy ? () => controller.current?.abort() : () => void generate()}
                className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#bca9f6] px-3 font-semibold text-[#1b142b] disabled:opacity-40"
              >
                {busy ? <Spinner className="size-[18px]" /> : <Mic2 size={18} />}{" "}
                {busy ? `${t.generating} · ${t.stop}` : t.generate}
              </button>
              {error && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-line bg-bg p-3 text-sm text-muted"
                >
                  {t[error]}
                </p>
              )}
            </section>
            {resultUrl && (
              <section className={card}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="font-semibold">{t.result}</h2>
                  <span className="text-xs text-muted">{t.synthetic}</span>
                </div>
                <VoicePlayer src={resultUrl} name={resultName} synthetic download={false} />
                <a
                  href={resultUrl}
                  download={resultName}
                  className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold"
                >
                  <Download size={17} />
                  {resultName.endsWith("mp3") ? t.download.replace("OGG", "MP3") : t.download}
                </a>
              </section>
            )}
            </>}
          </>
        )}
      </div>
    </div>
  );
}
