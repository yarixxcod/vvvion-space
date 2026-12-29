import { useEffect, useRef, useState } from "react";
import { AudioLines, ChevronLeft, Eraser, MessagesSquare, Mic2, Plus, Repeat2, Save, Sparkles, Volume2, WandSparkles, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useTx } from "@/lib/lang";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { ENGINE_NAMES, isCloner, SPEAK_MAX, SPEEDS, type Cloner, type VoiceFormat, type VoiceTone } from "@/lib/voice-engines";
import { MAX_CLONE_TEXT } from "@/lib/voice-studio";
import { Spinner } from "./spinner";
import { VoicePlayer } from "./voice-player";
import { area, base64Of, card, Chips, Consent, FORMATS, Made, MakeButton, SoundPick, studioHeaders, useExplain, useMaker, VoicePick, type StudioState } from "./voice-parts";

type Tab = "speak" | "clone" | "talk" | "change" | "sound" | "clean" | "design";
const EMPTY: StudioState = { cloners: [], tools: [], voices: [], samples: [] };
const USUAL: VoiceTone = { stability: 0.5, similarity: 0.75, style: 0 };

export function VoiceStudio({ onBack }: { onBack: () => void }) {
  const { user, isPending } = useCurrentUserState();
  return <Studio key={user?.id ?? "guest"} onBack={onBack} pending={isPending} />;
}

function Studio({ onBack, pending }: { onBack: () => void; pending: boolean }) {
  const tx = useTx(), explain = useExplain();
  const [state, setState] = useState<StudioState>(EMPTY);
  const [door, setDoor] = useState<"loading" | "open" | "guest" | "blocked" | "failed">("loading");
  const [round, setRound] = useState(0);
  const [tab, setTab] = useState<Tab>("speak");
  useEffect(() => {
    if (pending) return;
    const own = new AbortController();
    void fetch("/api/voice-studio", { cache: "no-store", signal: own.signal, headers: studioHeaders() }).then(async (response) => {
      const data = await response.json().catch(() => null) as (Partial<StudioState> & { code?: string }) | null;
      if (own.signal.aborted) return;
      if (!response.ok || !data) { setDoor(data?.code === "guest" ? "guest" : data?.code === "blocked" ? "blocked" : "failed"); return; }
      setState({ cloners: data.cloners ?? [], tools: data.tools ?? [], voices: data.voices ?? [], samples: data.samples ?? [] });
      setDoor("open");
    }).catch(() => { if (!own.signal.aborted) setDoor("failed"); });
    return () => own.abort();
  }, [pending, round]);
  async function drop(id: string) {
    if (!window.confirm(tx({ ru: "Удалить этот голос? Вернуть его будет нельзя.", en: "Delete this voice? It cannot be brought back.", kk: "Бұл дауысты өшіресіз бе? Қайтару мүмкін емес." }))) return;
    const answer = await fetch("/api/voice-studio", { method: "POST", headers: { ...studioHeaders(), "content-type": "application/json" }, body: JSON.stringify({ mode: "sample-drop", id }) }).catch(() => null);
    const data = await answer?.json().catch(() => null) as { samples?: StudioState["samples"]; code?: string } | null;
    if (answer?.ok && data?.samples) setState((now) => ({ ...now, samples: data.samples ?? [] })); else toast.error(explain(data?.code));
  }
  const tabs = [
    { id: "speak" as const, icon: Mic2, name: tx({ ru: "Озвучка", en: "Speech", kk: "Дыбыстау" }) },
    { id: "clone" as const, icon: AudioLines, name: tx({ ru: "Копия голоса", en: "Voice copy", kk: "Дауыс көшірмесі" }) },
    { id: "talk" as const, icon: MessagesSquare, name: tx({ ru: "Диалог", en: "Dialogue", kk: "Диалог" }) },
    { id: "change" as const, icon: Repeat2, name: tx({ ru: "Смена голоса", en: "Voice change", kk: "Дауыс ауыстыру" }) },
    { id: "sound" as const, icon: Volume2, name: tx({ ru: "Звуки", en: "Sounds", kk: "Дыбыстар" }) },
    { id: "clean" as const, icon: Eraser, name: tx({ ru: "Очистка", en: "Clean-up", kk: "Тазалау" }) },
    { id: "design" as const, icon: WandSparkles, name: tx({ ru: "Новый голос", en: "New voice", kk: "Жаңа дауыс" }) },
  ];
  const cloner = state.cloners.length > 0, samples = cloner ? state.samples : [];
  return (
    <div className="h-full overflow-y-auto px-4 pt-4 pb-8 text-fg">
      <div className="mx-auto max-w-3xl space-y-4">
        <button type="button" onClick={onBack} className="press flex min-h-11 items-center gap-2 text-sm text-muted"><ChevronLeft size={20} aria-hidden />{tx({ ru: "Сервисы", en: "Services", kk: "Сервистер" })}</button>
        <header><h1 className="text-3xl font-semibold tracking-tight">Voice Studio</h1><p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">{tx({ ru: "Озвучка текста, копия голоса по записи, диалоги на разные голоса и работа со звуком.", en: "Speech from text, a copy of a voice from a recording, dialogues and work with sound.", kk: "Мәтінді дыбыстау, жазба бойынша дауыс көшірмесі, диалогтар және дыбыспен жұмыс." })}</p></header>
        {door === "loading" ? <section className={`${card} grid place-items-center`}><Spinner /></section> : door !== "open" ? <section className={card}><p className="text-sm text-muted">{door === "guest" ? tx({ ru: "Войдите, чтобы открыть студию.", en: "Sign in to open the studio.", kk: "Студияны ашу үшін кіріңіз." }) : door === "blocked" ? tx({ ru: "Доступ ограничен.", en: "Access is restricted.", kk: "Қолжетімділік шектеулі." }) : explain("")}</p>{door === "guest" ? <Link to="/login" className="press mt-4 inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg">{tx({ ru: "Войти", en: "Sign in", kk: "Кіру" })}</Link> : <button type="button" className="press mt-4 min-h-11 rounded-xl border border-line px-4 text-sm" onClick={() => { setDoor("loading"); setRound((n) => n + 1); }}>{tx({ ru: "Проверить снова", en: "Check again", kk: "Қайта тексеру" })}</button>}</section> : <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={tx({ ru: "Что сделать", en: "What to do", kk: "Не істеу керек" })}>{tabs.map(({ id, icon: Mark, name }) => <button key={id} type="button" aria-pressed={tab === id} className={`press flex min-h-11 shrink-0 items-center gap-2 rounded-2xl px-4 text-sm font-medium ${tab === id ? "bg-accent text-accent-fg" : "bg-elev text-muted"}`} onClick={() => setTab(id)}><Mark className="size-4" aria-hidden />{name}</button>)}</div>
          {tab === "speak" ? <Speak state={{ ...state, samples }} onDrop={(id) => void drop(id)} /> : null}
          {tab === "clone" ? cloner ? <Clone state={state} onSamples={(next) => setState((now) => ({ ...now, samples: next }))} onDrop={(id) => void drop(id)} /> : <NotYet what="clone" /> : null}
          {tab === "talk" ? <Talk state={{ ...state, samples }} /> : null}
          {tab === "change" ? state.tools.includes("change") ? <Change state={state} /> : <NotYet what="tool" /> : null}
          {tab === "sound" ? state.tools.includes("sound") ? <Sounds /> : <NotYet what="tool" /> : null}
          {tab === "clean" ? state.tools.includes("clean") ? <Clean /> : <NotYet what="tool" /> : null}
          {tab === "design" ? state.tools.includes("design") ? <Design keep={cloner} onSamples={(next) => { setState((now) => ({ ...now, samples: next })); setTab("speak"); }} /> : <NotYet what="tool" /> : null}
        </>}
      </div>
    </div>
  );
}

/** A function is never hidden silently: the page says what it needs. */
function NotYet({ what }: { what: "clone" | "tool" }) {
  const tx = useTx();
  return <section className={card}><p className="text-sm font-medium">{tx({ ru: "Пока не подключено", en: "Not connected yet", kk: "Әзірге қосылмаған" })}</p><p className="mt-1 text-sm leading-relaxed text-muted">{what === "clone" ? tx({ ru: "Для копии голоса нужен движок. Администратор добавляет его ключ в админке, раздел Voice Studio: подойдёт Fish Audio, SiliconFlow, ElevenLabs или Qwen.", en: "A copy of a voice needs an engine. The administrator adds its key in the admin panel, Voice Studio: Fish Audio, SiliconFlow, ElevenLabs or Qwen.", kk: "Дауыс көшірмесіне қозғалтқыш керек. Әкімші оның кілтін Voice Studio бөлімінде қосады: Fish Audio, SiliconFlow, ElevenLabs немесе Qwen." }) : tx({ ru: "Эта функция работает через ElevenLabs. Администратор добавляет ключ в админке, раздел Voice Studio.", en: "This works through ElevenLabs. The administrator adds the key in the admin panel, Voice Studio.", kk: "Бұл ElevenLabs арқылы жұмыс істейді. Әкімші кілтті Voice Studio бөлімінде қосады." })}</p></section>;
}

/** How exactly to speak: pace, manner and the format of the file. */
function Manner({ speed, tone, format, tonal, onSpeed, onTone, onFormat }: { speed: number; tone: VoiceTone; format: VoiceFormat; tonal: boolean; onSpeed: (value: number) => void; onTone: (value: VoiceTone) => void; onFormat: (value: VoiceFormat) => void }) {
  const tx = useTx();
  const rows = [
    { id: "stability" as const, name: tx({ ru: "Ровность", en: "Steadiness", kk: "Тұрақтылық" }), note: tx({ ru: "меньше: живее, больше: спокойнее", en: "less is livelier, more is calmer", kk: "аз болса жанды, көп болса сабырлы" }) },
    { id: "similarity" as const, name: tx({ ru: "Сходство", en: "Likeness", kk: "Ұқсастық" }), note: tx({ ru: "насколько близко к образцу", en: "how close to the sample", kk: "үлгіге қаншалықты жақын" }) },
    { id: "style" as const, name: tx({ ru: "Выразительность", en: "Expression", kk: "Мәнерлілік" }), note: tx({ ru: "подчёркивает манеру речи", en: "stresses the manner of speech", kk: "сөйлеу мәнерін күшейтеді" }) },
  ];
  return <>
    <Chips label={tx({ ru: "Скорость", en: "Speed", kk: "Жылдамдық" })} items={SPEEDS.map((id) => ({ id: id as number, name: `${id}×` }))} value={speed} onPick={onSpeed} />
    <Chips label={tx({ ru: "Файл", en: "File", kk: "Файл" })} items={FORMATS} value={format} onPick={onFormat} />
    {tonal ? <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted">{tx({ ru: "Тонкая настройка", en: "Fine tuning", kk: "Дәл баптау" })}</summary>{rows.map((row) => <label key={row.id} className="mt-2 block text-sm">{row.name}<span className="ms-2 text-xs text-muted">{row.note}</span><input type="range" min={0} max={1} step={0.05} value={tone[row.id]} className="mt-1 h-8 w-full accent-current" onChange={(event) => onTone({ ...tone, [row.id]: Number(event.target.value) })} /></label>)}</details> : null}
  </>;
}
function TextField({ value, max, rows = 5, label, hint, onChange }: { value: string; max: number; rows?: number; label: string; hint: string; onChange: (value: string) => void }) {
  return <><div className="mb-3 flex justify-between gap-2"><h2 className="font-semibold">{label}</h2><span className="text-xs text-muted tabular-nums">{value.length}/{max}</span></div><textarea rows={rows} maxLength={max} value={value} aria-label={label} placeholder={hint} className={area} onChange={(event) => onChange(event.target.value)} /></>;
}
/** ElevenLabs understands the manner; a kept voice goes to it when it is connected. */
const tonal = (voice: string, state: StudioState) => voice.startsWith("elevenlabs:") || (voice.startsWith("own:") && state.cloners[0] === "elevenlabs");

function Speak({ state, onDrop }: { state: StudioState; onDrop: (id: string) => void }) {
  const tx = useTx(), maker = useMaker();
  const [picked, setPicked] = useState(""), [text, setText] = useState(""), [speed, setSpeed] = useState(1), [tone, setTone] = useState(USUAL), [format, setFormat] = useState<VoiceFormat>("mp3");
  const all = [...state.samples.map((item) => `own:${item.id}`), ...state.voices.map((item) => item.id)], voice = all.includes(picked) ? picked : all[0] ?? "";
  if (!all.length) return <section className={card}><p className="text-sm text-muted">{tx({ ru: "Готовых голосов пока нет: администратор ещё не подключил движок.", en: "There are no ready voices yet: no engine is connected.", kk: "Дайын дауыстар әзірге жоқ: қозғалтқыш қосылмаған." })}</p></section>;
  const max = voice.startsWith("own:") ? MAX_CLONE_TEXT : SPEAK_MAX;
  return <>
    <section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Голос", en: "Voice", kk: "Дауыс" })}</h2><VoicePick voices={state.voices} samples={state.samples} value={voice} onPick={setPicked} onDrop={onDrop} /></section>
    <section className={card}><TextField value={text} max={max} rows={6} label={tx({ ru: "Текст", en: "Text", kk: "Мәтін" })} hint={tx({ ru: "Что произнести", en: "What to say", kk: "Не айту керек" })} onChange={setText} />
      <Manner speed={speed} tone={tone} format={format} tonal={tonal(voice, state)} onSpeed={setSpeed} onTone={setTone} onFormat={setFormat} />
      <MakeButton maker={maker} ready={text.trim().length > 1 && text.length <= max} icon={<Mic2 size={18} aria-hidden />} onMake={() => void maker.make(() => ({ mode: "speak", voice, text, speed, format, ...(tonal(voice, state) ? { tone } : {}) }))}>{tx({ ru: "Озвучить", en: "Speak", kk: "Дыбыстау" })}</MakeButton></section>
    <Made maker={maker} />
  </>;
}

function Clone({ state, onSamples, onDrop }: { state: StudioState; onSamples: (next: StudioState["samples"]) => void; onDrop: (id: string) => void }) {
  const tx = useTx(), maker = useMaker(), keeper = useMaker();
  const engines = state.cloners.filter(isCloner);
  const [engine, setEngine] = useState<Cloner>(engines[0] ?? "fish"), [file, setFile] = useState<File | null>(null), [words, setWords] = useState(""), [name, setName] = useState(""), [text, setText] = useState("");
  const [consent, setConsent] = useState(false), [speed, setSpeed] = useState(1), [tone, setTone] = useState(USUAL), [format, setFormat] = useState<VoiceFormat>("mp3");
  async function keep() {
    if (!file) return;
    const answer = await keeper.ask(async () => ({ mode: "sample-add", name, transcript: words, consent, reference: await base64Of(file) }));
    const data = await answer?.json().catch(() => null) as { samples?: StudioState["samples"] } | null;
    if (data?.samples) { onSamples(data.samples); setName(""); toast.success(tx({ ru: "Голос сохранён, он уже в «Озвучке»", en: "The voice is kept, find it in Speech", kk: "Дауыс сақталды, ол «Дыбыстауда»" })); }
  }
  return <>
    <section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Образец голоса", en: "Voice sample", kk: "Дауыс үлгісі" })}</h2>
      <SoundPick file={file} disabled={maker.busy || keeper.busy} onFile={(next) => { setFile(next); setConsent(false); maker.clear(); }} hint={tx({ ru: "Лучше 10–30 секунд спокойной речи одного человека без музыки. Подойдёт аудио или видео до 12 МБ, лишнее отрежем сами.", en: "Best is 10–30 seconds of calm speech of one person without music. Audio or video up to 12 MB, we trim the rest.", kk: "Бір адамның музыкасыз 10–30 секунд сабырлы сөзі жақсы. 12 МБ дейін аудио не видео." })} />
      <label className="mt-4 block text-sm text-muted">{tx({ ru: "Что сказано в записи", en: "What is said in the recording", kk: "Жазбада не айтылған" })}<textarea rows={2} maxLength={1_000} value={words} className={`${area} mt-1`} placeholder={tx({ ru: "Необязательно, но с текстом голос выходит точнее", en: "Optional, but the voice is closer with it", kk: "Міндетті емес, бірақ мәтінмен дәлірек" })} onChange={(event) => setWords(event.target.value)} /></label>
      <Consent checked={consent} onChange={setConsent} />
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4"><input className="field min-w-0 flex-1" maxLength={40} value={name} aria-label={tx({ ru: "Имя голоса", en: "Name of the voice", kk: "Дауыс аты" })} placeholder={tx({ ru: "Имя, чтобы сохранить голос", en: "A name to keep the voice", kk: "Сақтау үшін атау" })} onChange={(event) => setName(event.target.value)} /><button type="button" disabled={keeper.busy || !file || !consent || !name.trim()} className="press flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm font-medium disabled:opacity-40" onClick={() => void keep()}>{keeper.busy ? <Spinner className="size-4" /> : <Save className="size-4" aria-hidden />}{tx({ ru: "Сохранить", en: "Keep", kk: "Сақтау" })}</button></div>
      {keeper.error ? <p role="alert" className="mt-2 text-sm text-danger">{keeper.error}</p> : null}
      <p className="mt-3 text-xs leading-relaxed text-muted">{tx({ ru: "Без сохранения запись нигде не остаётся. Сохранённый голос видите только вы, удалить его можно в любой момент.", en: "Without keeping, the recording stays nowhere. Only you see a kept voice and can delete it any time.", kk: "Сақтамасаңыз, жазба еш жерде қалмайды. Сақталған дауысты тек сіз көресіз." })}</p>
    </section>
    <section className={card}><TextField value={text} max={MAX_CLONE_TEXT} label={tx({ ru: "Что произнести этим голосом", en: "What this voice should say", kk: "Осы дауыспен не айту керек" })} hint={tx({ ru: "Напишите текст", en: "Write the text", kk: "Мәтінді жазыңыз" })} onChange={setText} />
      {engines.length > 1 ? <Chips label={tx({ ru: "Движок", en: "Engine", kk: "Қозғалтқыш" })} items={engines.map((id) => ({ id, name: ENGINE_NAMES[id] }))} value={engine} onPick={setEngine} /> : null}
      <Manner speed={speed} tone={tone} format={format} tonal={engine === "elevenlabs"} onSpeed={setSpeed} onTone={setTone} onFormat={setFormat} />
      <p className="mt-3 text-xs leading-relaxed text-muted">{tx({ ru: `Запись и текст получит ${ENGINE_NAMES[engine]}: он и создаёт речь.`, en: `The recording and the text go to ${ENGINE_NAMES[engine]}, which makes the speech.`, kk: `Жазба мен мәтін ${ENGINE_NAMES[engine]} сервисіне жіберіледі.` })}</p>
      <MakeButton maker={maker} ready={Boolean(file && consent && text.trim())} icon={<Mic2 size={18} aria-hidden />} onMake={() => void maker.make(async () => ({ reference: await base64Of(file!), text, transcript: words, consent, provider: engine, speed, format, ...(engine === "elevenlabs" ? { tone } : {}) }))}>{tx({ ru: "Произнести", en: "Say it", kk: "Айту" })}</MakeButton></section>
    <Made maker={maker} />
    {state.samples.length ? <section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Сохранённые голоса", en: "Kept voices", kk: "Сақталған дауыстар" })}</h2><VoicePick voices={[]} samples={state.samples} value="" onPick={() => undefined} onDrop={onDrop} /></section> : null}
  </>;
}

type Line = { key: number; voice: string; text: string };
function Talk({ state }: { state: StudioState }) {
  const tx = useTx(), maker = useMaker(), next = useRef(2);
  const names = [...state.samples.map((item) => ({ id: `own:${item.id}`, name: item.name })), ...state.voices.map((item) => ({ id: item.id, name: item.name }))];
  const [lines, setLines] = useState<Line[]>([{ key: 0, voice: "", text: "" }, { key: 1, voice: "", text: "" }]), [format, setFormat] = useState<VoiceFormat>("mp3");
  const voiceOf = (line: Line, at: number) => names.some((item) => item.id === line.voice) ? line.voice : names[at % Math.max(1, Math.min(2, names.length))]?.id ?? "";
  const set = (key: number, patch: Partial<Line>) => setLines((now) => now.map((line) => line.key === key ? { ...line, ...patch } : line));
  const total = lines.reduce((sum, line) => sum + line.text.length, 0);
  if (!names.length) return <section className={card}><p className="text-sm text-muted">{tx({ ru: "Для диалога нужны голоса. Их добавит администратор в разделе Voice Studio.", en: "A dialogue needs voices. The administrator adds them in Voice Studio.", kk: "Диалогқа дауыстар керек. Оларды әкімші қосады." })}</p></section>;
  return <>
    <section className={card}><div className="mb-3 flex justify-between gap-2"><h2 className="font-semibold">{tx({ ru: "Реплики", en: "Lines", kk: "Репликалар" })}</h2><span className="text-xs text-muted tabular-nums">{total}/{SPEAK_MAX}</span></div>
      <ol className="grid gap-3">{lines.map((line, at) => <li key={line.key} className="rounded-2xl bg-bg p-3"><div className="mb-2 flex items-center gap-2"><select className="field min-w-0 flex-1" value={voiceOf(line, at)} aria-label={tx({ ru: "Голос реплики", en: "Voice of the line", kk: "Реплика дауысы" })} onChange={(event) => set(line.key, { voice: event.target.value })}>{names.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{lines.length > 1 ? <button type="button" className="press grid size-11 shrink-0 place-items-center text-muted" aria-label={tx({ ru: "Убрать реплику", en: "Remove the line", kk: "Репликаны алып тастау" })} onClick={() => setLines((now) => now.filter((item) => item.key !== line.key))}><X className="size-4" aria-hidden /></button> : null}</div><textarea rows={2} maxLength={1_000} value={line.text} className={area} aria-label={tx({ ru: "Текст реплики", en: "Text of the line", kk: "Реплика мәтіні" })} placeholder={tx({ ru: "Что говорит этот голос", en: "What this voice says", kk: "Бұл дауыс не айтады" })} onChange={(event) => set(line.key, { text: event.target.value })} /></li>)}</ol>
      {lines.length < 20 ? <button type="button" className="press mt-3 flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-accent" onClick={() => setLines((now) => [...now, { key: next.current++, voice: now[now.length - 2]?.voice ?? "", text: "" }])}><Plus className="size-4" aria-hidden />{tx({ ru: "Ещё реплика", en: "One more line", kk: "Тағы реплика" })}</button> : null}
      <Chips label={tx({ ru: "Файл", en: "File", kk: "Файл" })} items={FORMATS} value={format} onPick={setFormat} />
      <MakeButton maker={maker} ready={total > 1 && total <= SPEAK_MAX && lines.every((line) => line.text.trim().length > 1)} icon={<MessagesSquare size={18} aria-hidden />} onMake={() => void maker.make(() => ({ mode: "talk", format, lines: lines.map((line, at) => ({ voice: voiceOf(line, at), text: line.text, speed: 1 })) }))}>{tx({ ru: "Собрать диалог", en: "Make the dialogue", kk: "Диалог құрастыру" })}</MakeButton></section>
    <Made maker={maker} />
  </>;
}

function Change({ state }: { state: StudioState }) {
  const tx = useTx(), maker = useMaker(), voices = state.voices.filter((item) => item.engine === "elevenlabs");
  const [file, setFile] = useState<File | null>(null), [picked, setPicked] = useState(""), [consent, setConsent] = useState(false);
  const voice = picked || (state.samples[0] ? `own:${state.samples[0].id}` : voices[0]?.id ?? "");
  return <>
    <section className={card}><h2 className="mb-1 font-semibold">{tx({ ru: "Ваша запись", en: "Your recording", kk: "Сіздің жазбаңыз" })}</h2><SoundPick file={file} disabled={maker.busy} onFile={setFile} hint={tx({ ru: "Слова, паузы и интонация останутся, сменится только голос. До 12 МБ, первые 4,5 минуты.", en: "Words, pauses and intonation stay, only the voice changes. Up to 12 MB, the first 4.5 minutes.", kk: "Сөздер мен интонация қалады, тек дауыс өзгереді. 12 МБ дейін." })} /></section>
    <section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Новый голос", en: "The new voice", kk: "Жаңа дауыс" })}</h2><VoicePick voices={voices} samples={state.samples} value={voice} onPick={setPicked} /><Consent checked={consent} onChange={setConsent} />
      <MakeButton maker={maker} ready={Boolean(file && voice && consent)} icon={<Repeat2 size={18} aria-hidden />} onMake={() => void maker.make(async () => ({ mode: "change", voice, consent, audio: await base64Of(file!) }))}>{tx({ ru: "Сменить голос", en: "Change the voice", kk: "Дауысты ауыстыру" })}</MakeButton></section>
    <Made maker={maker} />
  </>;
}
function Sounds() {
  const tx = useTx(), maker = useMaker();
  const [text, setText] = useState(""), [seconds, setSeconds] = useState(0), [loop, setLoop] = useState(false);
  return <>
    <section className={card}><TextField value={text} max={400} rows={3} label={tx({ ru: "Какой нужен звук", en: "What sound you need", kk: "Қандай дыбыс керек" })} hint={tx({ ru: "Дождь по жестяной крыше, вдалеке гром", en: "Rain on a tin roof, distant thunder", kk: "Қаңылтыр шатырдағы жаңбыр, алыстан күн күркірі" })} onChange={setText} />
      <Chips label={tx({ ru: "Длина", en: "Length", kk: "Ұзақтығы" })} items={[{ id: 0, name: tx({ ru: "Сама", en: "Auto", kk: "Өзі" }) }, ...[3, 5, 10, 20].map((id) => ({ id, name: `${id} ${tx({ ru: "с", en: "s", kk: "с" })}` }))]} value={seconds} onPick={setSeconds} />
      <label className="mt-3 flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-current" checked={loop} onChange={(event) => setLoop(event.target.checked)} />{tx({ ru: "Без шва, чтобы звучал по кругу", en: "Seamless, to play in a loop", kk: "Айналып ойнайтын" })}</label>
      <MakeButton maker={maker} ready={text.trim().length > 2} icon={<Sparkles size={18} aria-hidden />} onMake={() => void maker.make(() => ({ mode: "sound", text, seconds, loop }))}>{tx({ ru: "Создать звук", en: "Make the sound", kk: "Дыбыс жасау" })}</MakeButton></section>
    <Made maker={maker} />
  </>;
}
function Clean() {
  const tx = useTx(), maker = useMaker(), [file, setFile] = useState<File | null>(null);
  return <><section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Запись с шумом", en: "A noisy recording", kk: "Шулы жазба" })}</h2><SoundPick file={file} disabled={maker.busy} onFile={setFile} hint={tx({ ru: "Уберём шум, эхо и музыку, оставим речь. Нужно хотя бы 5 секунд, до 12 МБ.", en: "We remove noise, echo and music and leave the speech. At least 5 seconds, up to 12 MB.", kk: "Шуды, жаңғырықты және музыканы алып тастап, сөзді қалдырамыз. Кемінде 5 секунд." })} /><MakeButton maker={maker} ready={Boolean(file)} icon={<Eraser size={18} aria-hidden />} onMake={() => void maker.make(async () => ({ mode: "clean", audio: await base64Of(file!) }))}>{tx({ ru: "Очистить", en: "Clean up", kk: "Тазалау" })}</MakeButton></section><Made maker={maker} /></>;
}
function Design({ keep, onSamples }: { keep: boolean; onSamples: (next: StudioState["samples"]) => void }) {
  const tx = useTx(), maker = useMaker(), keeper = useMaker();
  const [text, setText] = useState(""), [name, setName] = useState(""), [found, setFound] = useState<{ variants: string[]; words: string }>({ variants: [], words: "" });
  async function make() { setFound({ variants: [], words: "" }); const answer = await maker.ask(() => ({ mode: "design", text })); const data = await answer?.json().catch(() => null) as typeof found | null; if (data?.variants) setFound(data); }
  async function save(sound: string) { const answer = await keeper.ask(() => ({ mode: "sample-add", name: name.trim() || text.trim().slice(0, 30), transcript: found.words, consent: true, reference: sound })); const data = await answer?.json().catch(() => null) as { samples?: StudioState["samples"] } | null; if (data?.samples) { toast.success(tx({ ru: "Голос сохранён", en: "The voice is kept", kk: "Дауыс сақталды" })); onSamples(data.samples); } }
  return <>
    <section className={card}><TextField value={text} max={600} rows={3} label={tx({ ru: "Опишите голос", en: "Describe the voice", kk: "Дауысты сипаттаңыз" })} hint={tx({ ru: "Пожилой сказочник, низкий тёплый голос, говорит неторопливо", en: "An old storyteller, a low warm voice, unhurried", kk: "Қарт ертекші, жуан жылы дауыс, асықпай сөйлейді" })} onChange={setText} /><p className="mt-2 text-xs text-muted">{tx({ ru: "Лучше от 20 символов: возраст, тембр, темп, настроение. Голос выдуманный, он не копирует настоящего человека.", en: "Twenty characters or more is better: age, timbre, pace, mood. The voice is invented and copies no real person.", kk: "20 таңбадан көп болғаны жақсы: жасы, тембрі, қарқыны. Дауыс ойдан шығарылған." })}</p><MakeButton maker={maker} ready={text.trim().length >= 20} icon={<WandSparkles size={18} aria-hidden />} onMake={() => void make()}>{tx({ ru: "Придумать голос", en: "Invent a voice", kk: "Дауыс ойлап табу" })}</MakeButton></section>
    {found.variants.length ? <section className={card}><h2 className="mb-3 font-semibold">{tx({ ru: "Варианты", en: "Variants", kk: "Нұсқалар" })}</h2>{keep ? <input className="field mb-3" maxLength={40} value={name} aria-label={tx({ ru: "Имя голоса", en: "Name of the voice", kk: "Дауыс аты" })} placeholder={tx({ ru: "Имя голоса", en: "Name of the voice", kk: "Дауыс аты" })} onChange={(event) => setName(event.target.value)} /> : null}<div className="grid gap-3">{found.variants.map((sound, at) => <div key={at} className="rounded-2xl bg-bg p-3"><VoicePlayer64 sound={sound} name={`voice-${at + 1}.mp3`} />{keep ? <button type="button" disabled={keeper.busy} className="press mt-2 flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-accent disabled:opacity-40" onClick={() => void save(sound)}><Save className="size-4" aria-hidden />{tx({ ru: "Оставить этот", en: "Keep this one", kk: "Осыны қалдыру" })}</button> : null}</div>)}</div>{keeper.error ? <p role="alert" className="mt-2 text-sm text-danger">{keeper.error}</p> : null}</section> : null}
  </>;
}
function VoicePlayer64({ sound, name }: { sound: string; name: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const bytes = Uint8Array.from(atob(sound), (letter) => letter.charCodeAt(0)); const next = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" })); setUrl(next); return () => URL.revokeObjectURL(next); }, [sound]);
  return url ? <VoicePlayer src={url} name={name} synthetic /> : null;
}
