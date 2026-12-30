import { readVoiceReplies, watchVoiceReplies, writeVoiceReplies } from "@/lib/ai/voice-reply";
import { ASSISTANT_NAME_LIMIT, cleanAssistantName } from "@/lib/ai/assistant-name";
import { DEFAULT_NAME } from "@/lib/ai/defaults";
import { MemoryPanel } from "@/components/yaronetic/memory-panel";
import { diskAccessEnabled, setDiskAccess } from "@/lib/ai/disk-access";
import { readAgentPrefs, writeAgentPrefs, type AgentPrefs } from "@/lib/ai/agent-prefs";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as Dialog from "@radix-ui/react-dialog";
import { AudioLines, Bot, Check, ChevronDown, Maximize2, MessageCircleQuestion, Plug, Smile, Sparkles, X } from "lucide-react";
import { pushBackLayer } from "@/lib/app-back";
import { openPet } from "@/lib/pet/open";
import { toast } from "sonner";
import { FaceStage } from "@/components/yaronetic/face-stage";
import { PetFace } from "@/components/yaronetic/look-face";
import { MyFace, putOnLook, useMyLooks, useWornLook } from "@/components/yaronetic/worn-look";
import { FACE_VARIANTS, ModelFace, type FaceVariant } from "@/components/yaronetic/model-face";
import { SEARCH_ENGINES, type SearchEngine } from "@/lib/ai/search-engine";
import { ui } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

const chatSettingsTitle = { ru: "Настройки ИИ-чата", en: "AI chat settings", kk: "ЖИ чат баптаулары" } as const;

export function SettingsDialog({
  open,
  chatId,
  onOpenChange,
  displayName,
  onDisplayName,
  nameAccount,
  nameLoading,
  face,
  onFace,
  searchEngine,
  onSearchEngine,
  onOpenMcp,
  prompt,
  onPrompt,
  promptLocked = false,
  promptNote,
  interestsLabel,
  onEditInterests,
  personas,
  activePersona,
  onClear,
}: {
  open: boolean;
  chatId?: string | null;
  onOpenChange: (open: boolean) => void;
  displayName: string | null;
  onDisplayName: (value: string) => Promise<void>;
  nameAccount: string | null;
  nameLoading: boolean;
  face: FaceVariant;
  onFace: (face: FaceVariant) => void;
  searchEngine: SearchEngine;
  onSearchEngine: (engine: SearchEngine) => void;
  onOpenMcp: () => void;
  prompt: string;
  onPrompt: (value: string) => void;
  promptLocked?: boolean;
  promptNote?: string;
  interestsLabel?: string;
  onEditInterests?: () => void;
  personas?: { id: string; name: string; role: string; prompt: string | null; face?: string }[];
  activePersona?: string | null;
  onClear: () => Promise<void> | void;
}) {
  const [draft, setDraft] = useState(prompt);
  const [stage, setStage] = useState(false);
  const worn = useWornLook(), mine = useMyLooks(open && !!nameAccount);
  const lang = useLang();
  const tx = useTx();
  useEffect(() => {
    if (open) setDraft(prompt);
  }, [open, prompt]);
  useEffect(() => {
    if (!open) return;
    return pushBackLayer(() => onOpenChange(false));
  }, [open, onOpenChange]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[80]" />
        <Dialog.Content onEscapeKeyDown={(event) => { if (stage) event.preventDefault(); }} onInteractOutside={(event) => { if (stage) event.preventDefault(); }} className="vv-sheet vv-sheet--layout vv-sheet--full vv-chat-settings fixed inset-x-0 bottom-0 z-[90] flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-auto sm:max-h-[min(720px,calc(100dvh-3rem))] sm:w-[min(36rem,calc(100vw-3rem))] sm:-translate-x-1/2 sm:-translate-y-1/2">
          <header className="vv-account-settings-head flex shrink-0 items-center gap-3 px-3 py-3 sm:px-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent" aria-hidden="true"><Sparkles className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="break-words text-xl font-semibold">{tx(chatSettingsTitle)}</Dialog.Title>
              <Dialog.Description className="text-xs text-muted">{tx({ ru: "Ассистент, память и инструменты", en: "Assistant, memory and tools", kk: "Көмекші, жад және құралдар" })}</Dialog.Description>
            </div>
            <Dialog.Close className="press grid size-11 shrink-0 place-items-center rounded-xl bg-subtle text-muted hover:text-fg" aria-label={ui(lang, "close")}>
              <X className="size-5" aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
            <Group icon={<Smile />} title={tx({ ru: "Ассистент", en: "Assistant", kk: "Көмекші" })}>
              <AssistantNameField key={nameAccount ?? "guest"} saved={displayName} enabled={!!nameAccount} loading={nameLoading} onSave={onDisplayName} />
              <p className="mt-4 text-sm text-muted">{tx({ ru: "Лицо", en: "Face", kk: "Бет" })}</p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {mine.map((look) => (
                  <button key={look.id} type="button" aria-pressed={worn?.id === look.id} className={cn("press flex flex-col items-center gap-1 rounded-2xl border px-1 py-2", worn?.id === look.id ? "border-accent bg-subtle text-fg" : "border-line text-muted")}
                    onClick={() => void putOnLook(look).catch(() => toast.error(tx({ ru: "Не получилось. Проверьте связь", en: "It did not work. Check the connection", kk: "Болмады. Байланысты тексеріңіз" })))}>
                    <PetFace look={look.code} variant={face} size={36} />
                    <span className="max-w-full truncate text-xs">{look.title || tx({ ru: "Мой облик", en: "My look", kk: "Менің келбетім" })}</span>
                  </button>
                ))}
                {FACE_VARIANTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={!worn && face === item.id}
                    aria-label={tx({ ru: `Лицо «${tx(item.label)}»`, en: `Face “${tx(item.label)}”`, kk: `«${tx(item.label)}» беті` })}
                    className={cn(
                      "press flex flex-col items-center gap-1 rounded-2xl border px-1 py-2",
                      !worn && face === item.id ? "border-accent bg-subtle text-fg" : "border-line text-muted",
                    )}
                    onClick={() => onFace(item.id)}
                  >
                    <ModelFace name={tx(item.label)} variant={item.id} mood="idle" size={36} />
                    <span className="text-xs">{tx(item.label)}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="press mt-3 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-subtle px-3 text-left text-sm" onClick={() => setStage(true)}>
                <MyFace variant={face} mood="happy" size={36} />
                <span className="min-w-0 flex-1"><span className="block font-medium">{tx({ ru: "Открыть на весь экран", en: "Open full screen", kk: "Толық экранда ашу" })}</span><span className="block text-xs text-muted">{tx({ ru: "Объёмный вид, движения и эмоции", en: "Depth, motion and emotions", kk: "Көлем, қозғалыс және эмоциялар" })}</span></span>
                <Maximize2 className="size-4 text-muted" />
              </button>
              {nameAccount ? <button type="button" className="press mt-2 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-subtle px-3 text-left text-sm" onClick={() => { onOpenChange(false); openPet(); }}>
                <img src="/food/cookie.webp" alt="" width={36} height={36} className="size-9" />
                <span className="min-w-0 flex-1"><span className="block font-medium">{tx({ ru: "Покормить", en: "Feed it", kk: "Тамақтандыру" })}</span><span className="block text-xs text-muted">{tx({ ru: "Это ваш вион: за заботу он приносит награды", en: "It is your vion: care for it and it brings rewards", kk: "Бұл сіздің вионыңыз: қамқорлық үшін сыйлық әкеледі" })}</span></span>
              </button> : null}
              {stage ? <FaceStage face={face} chosen={face} own={!!nameAccount} onChoose={onFace} onClose={() => setStage(false)} /> : null}
              <Fold title={activePersona ? tx({ ru: "Текст персонажа", en: "Character text", kk: "Кейіпкер мәтіні" }) : tx({ ru: "Указания для ИИ", en: "Instructions for the AI", kk: "ЖИ-ге нұсқаулар" })}>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-sm text-muted">
                {activePersona
                  ? tx({ ru: "Текст персонажа", en: "Character text", kk: "Кейіпкер мәтіні" })
                  : promptLocked
                    ? tx({ ru: "Общий текст ИИ", en: "Shared AI text", kk: "ЖИ-дің ортақ мәтіні" })
                    : tx({ ru: "Свой промпт", en: "Your prompt", kk: "Өз промптың" })}
              </span>
              <textarea
                className="field min-h-32 resize-y py-2 read-only:opacity-80"
                value={activePersona ? personas?.find((item) => item.id === activePersona)?.prompt || draft : draft}
                maxLength={8000}
                readOnly={promptLocked || Boolean(activePersona)}
                onChange={(event) => {
                  if (promptLocked || activePersona) return;
                  const next = event.target.value.slice(0, 8000);
                  setDraft(next);
                  onPrompt(next);
                }}
              />
              <p className="mt-1.5 text-[13px] text-muted">
                {activePersona
                  ? tx({ ru: "Это текст купленного персонажа. Чтобы вернуть свой, выберите «Без персонажа».", en: "This is the bought character’s text. Choose “No character” to use yours again.", kk: "Бұл сатып алынған кейіпкердің мәтіні. Өзіңіздікін қайтару үшін «Кейіпкерсіз» таңдаңыз." })
                  : promptNote || tx({ ru: "Его видит встроенный чат, если для ИИ не задан общий текст. Адреса и ключи здесь не меняются.", en: "The built-in chat sees this unless a shared text is set for the AI. Addresses and keys are not changed here.", kk: "ЖИ-ге ортақ мәтін берілмесе, ішкі чат осыны көреді. Мекенжай мен кілт мұнда өзгермейді." })}
              </p>
            </label>
              </Fold>
            </Group>
            <VoiceReplySetting key={nameAccount || "guest"} userId={nameAccount} open={open} />
            <AgentAccess engines={
              <div className="flex flex-wrap gap-1.5">
                {SEARCH_ENGINES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={searchEngine === item.id}
                    className={cn(
                      "press min-h-11 min-w-[7.5rem] flex-1 rounded-xl border px-2 text-sm",
                      searchEngine === item.id ? "border-accent bg-subtle text-fg" : "border-line text-muted",
                    )}
                    onClick={() => onSearchEngine(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            } />
            <Group icon={<Plug />} title={tx({ ru: "Подключения MCP", en: "MCP connections", kk: "MCP қосылымдары" })}
              hint={tx({ ru: "Внешние инструменты для ИИ. Хранятся в аккаунте.", en: "External tools for the AI. Saved to your account.", kk: "ЖИ-ге арналған сыртқы құралдар. Аккаунтта сақталады." })}
              action={<button type="button" className="press min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm" onClick={onOpenMcp}>{tx({ ru: "Настроить", en: "Set up", kk: "Баптау" })}</button>} />
            <div className="[&>section]:mt-0"><MemoryPanel chatId={chatId} /></div>
            {onEditInterests ? (
              <Group icon={<MessageCircleQuestion />} title={tx({ ru: "Вопросы на главной", en: "Questions on the home screen", kk: "Басты беттегі сұрақтар" })}
                hint={interestsLabel || ui(lang, "interestsGeneral")}
                action={<button type="button" className="press min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm" onClick={onEditInterests}>{tx({ ru: "Изменить", en: "Change", kk: "Өзгерту" })}</button>} />
            ) : null}
            <ClearLocal onClear={onClear} />
          </div>
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 sm:px-5">
            <p className="max-w-[24ch] text-xs leading-snug text-muted">
              {tx({ ru: "Изменения применяются сразу.", en: "Changes apply immediately.", kk: "Өзгерістер бірден қолданылады." })}
            </p>
            <Dialog.Close className="press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg">
              <Check className="size-4" aria-hidden="true" />
              {tx({ ru: "Готово", en: "Done", kk: "Дайын" })}
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Group({ icon, title, hint, action, children }: { icon: ReactNode; title: string; hint?: string; action?: ReactNode; children?: ReactNode }) {
  return <section className="vv-account-settings-group p-3 sm:p-4">
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent [&>svg]:size-[1.125rem]" aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint ? <p className="mt-0.5 text-xs leading-relaxed text-muted">{hint}</p> : null}
      </div>
      {action}
    </div>
    {children ? <div className="mt-3 empty:hidden">{children}</div> : null}
  </section>;
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return <details className="group mt-2 border-t border-line">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm [&::-webkit-details-marker]:hidden">
      {title}<ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
    </summary>
    {children}
  </details>;
}

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
    className="press grid min-h-11 w-12 shrink-0 place-items-center rounded-xl disabled:opacity-40">
    <span className={cn("relative block h-7 w-12 rounded-full border transition-colors", checked ? "border-accent bg-accent" : "border-line-strong bg-subtle")}>
      <span className={cn("absolute top-1/2 size-5 -translate-y-1/2 rounded-full transition-[left]", checked ? "left-[calc(100%-1.375rem)] bg-accent-fg" : "left-0.5 bg-fg")} />
    </span>
  </button>;
}

function VoiceReplySetting({ userId, open }: { userId: string | null; open: boolean }) {
  const tx = useTx();
  const [enabled, setEnabled] = useState(() => readVoiceReplies(userId) === "auto");
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => watchVoiceReplies(() => setEnabled(readVoiceReplies(userId) === "auto")), [userId]);
  useEffect(() => {
    if (!open || !userId) return;
    const controller = new AbortController();
    setReady(null);
    void fetch("/api/tts", {cache:"no-store", credentials:"same-origin", signal:controller.signal})
      .then(async response => { const row = await response.json(); if (!controller.signal.aborted) setReady(response.ok && row.ready === true); })
      .catch(() => { if (!controller.signal.aborted) setReady(false); });
    return () => controller.abort();
  }, [userId, open]);
  return <Group icon={<AudioLines />} title={tx({ru:"Живые голосовые",en:"Voice replies",kk:"Жанды дауыстық жауаптар"})}
    hint={tx({ru:"Когда это уместно, ИИ пришлёт короткое голосовое вместо текста. Слова открываются кнопкой «Аа».",en:"When it fits, the AI sends a short voice message instead of text. Tap “Аа” to read it.",kk:"Орынды кезде ЖИ мәтін орнына қысқа дауыстық хабарлама жібереді. Мәтінін «Аа» батырмасы ашады."})}
    action={<Switch label={tx({ru:"Живые голосовые",en:"Voice replies",kk:"Жанды дауыстық жауаптар"})} checked={enabled} disabled={!userId}
      onChange={(next) => { if (userId) writeVoiceReplies(userId, next ? "auto" : "off"); }} />}>
    {userId && ready === false && <p role="status" className="text-xs text-muted">{tx({ru:"Служебная TTS-модель пока недоступна, ответы останутся текстовыми.",en:"The configured TTS service is unavailable. Replies will remain text.",kk:"TTS қызметі әзірге қолжетімсіз, жауаптар мәтін күйінде қалады."})}</p>}
    {!userId && <p className="text-xs text-muted">{tx({ru:"Войдите в аккаунт, чтобы включить.",en:"Sign in to enable.",kk:"Қосу үшін аккаунтқа кіріңіз."})}</p>}
  </Group>;
}

function ClearLocal({ onClear }: { onClear: () => Promise<void> | void }) {
  const tx = useTx();
  const lang = useLang();
  return (
    <div className="border-t border-line pt-4">
      <AlertDialog.Root>
        <AlertDialog.Trigger className="press h-11 rounded-2xl border border-line px-3 text-sm text-danger">
          {tx({ ru: "Очистить локальные данные", en: "Clear local data", kk: "Жергілікті деректі тазалау" })}
        </AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[100] bg-black/50" />
          <AlertDialog.Content className="fixed top-1/2 left-1/2 z-[101] w-[min(calc(100%-2rem),24rem)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line bg-elev p-5">
            <AlertDialog.Title className="text-lg font-medium">{tx({ ru: "Очистить данные чата?", en: "Clear chat data?", kk: "Чат деректерін тазалау керек пе?" })}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted">
              {tx({ ru: "Диалоги и настройки чата исчезнут из этого браузера. История аккаунта и тема оформления останутся.", en: "Chats and chat preferences will leave this browser. Account history and the appearance theme stay.", kk: "Диалогтар мен чат баптаулары осы браузерден өшеді. Аккаунт тарихы мен көрініс тақырыбы сақталады." })}
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Cancel className="press h-11 rounded-2xl border border-line px-4 text-sm">{ui(lang, "cancel")}</AlertDialog.Cancel>
              <AlertDialog.Action className="press h-11 rounded-2xl bg-danger px-4 text-sm font-medium text-bg" onClick={() => void onClear()}>
                {tx({ ru: "Очистить", en: "Clear", kk: "Тазалау" })}
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}

function AssistantNameField({ saved, enabled, loading, onSave }: {
  saved: string | null;
  enabled: boolean;
  loading: boolean;
  onSave: (name: string) => Promise<void>;
}) {
  const tx = useTx();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<"saved" | "error" | null>(null);
  const value = draft ?? saved ?? "";
  const clean = cleanAssistantName(value);
  const unchanged = (clean || null) === saved;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || loading || !enabled || unchanged) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(clean);
      setDraft(null);
      setFeedback("saved");
    } catch {
      setFeedback("error");
    } finally {
      setSaving(false);
    }
  }
  return <form onSubmit={submit}>
    <Field label={tx({ ru: "Имя ассистента", en: "Assistant name", kk: "Көмекшінің аты" })}>
      <input value={value} placeholder={DEFAULT_NAME} onChange={event => {
        setDraft([...event.target.value].slice(0, ASSISTANT_NAME_LIMIT).join(""));
        setFeedback(null);
      }} className="field" disabled={!enabled || loading || saving} />
    </Field>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-muted">{enabled
        ? tx({ ru: "Синхронизируется с аккаунтом", en: "Synced with your account", kk: "Аккаунтыңызбен синхрондалады" })
        : tx({ ru: "Войдите, чтобы изменить имя", en: "Sign in to change the name", kk: "Атты өзгерту үшін кіріңіз" })}</span>
      {enabled ? <button type="submit" className="press rounded-xl border border-line px-3 py-2 text-sm disabled:opacity-50" disabled={saving || loading || unchanged}>
        {saving
          ? tx({ ru: "Сохраняю…", en: "Saving…", kk: "Сақталуда…" })
          : tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}
      </button> : null}
    </div>
    {feedback === "error" ? <p role="alert" className="mt-2 text-sm">{tx({ ru: "Имя не сохранилось. Попробуйте ещё раз.", en: "Could not save the name. Try again.", kk: "Ат сақталмады. Қайталап көріңіз." })}</p>
      : feedback === "saved" ? <p role="status" className="mt-2 text-sm text-muted">{tx({ ru: "Имя сохранено", en: "Name saved", kk: "Ат сақталды" })}</p> : null}
  </form>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      {children}
    </label>
  );
}

function AgentAccess({ engines }: { engines: ReactNode }) {
  const tx = useTx();
  const [prefs, setPrefs] = useState<AgentPrefs | null>(null);
  useEffect(() => {
    const sync = () => setPrefs(readAgentPrefs());
    sync();
    window.addEventListener("vv-agent", sync);
    return () => window.removeEventListener("vv-agent", sync);
  }, []);
  if (!prefs) return null;
  const save = (next: AgentPrefs) => {
    setPrefs(next);
    writeAgentPrefs(next);
    if (next.files !== diskAccessEnabled()) setDiskAccess(next.files);
    window.dispatchEvent(new Event("vv-agent"));
  };
  const row = (label: string, hint: string, checked: boolean, onChange: (value: boolean) => void) => (
    <div className="mt-2 flex min-h-11 items-center justify-between gap-3 border-t border-line pt-2 text-sm">
      <span><span className="font-medium">{label}</span><span className="mt-0.5 block text-xs leading-relaxed text-muted">{hint}</span></span>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  );
  return <Group icon={<Bot />} title={tx({ ru: "Возможности ИИ", en: "What the AI can do", kk: "ЖИ мүмкіндіктері" })}
    hint={tx({ ru: "Что ассистент может делать сам во время ответа.", en: "What the assistant may do on its own while answering.", kk: "Жауап беру кезінде көмекші өзі не істей алады." })}>
    <p className="text-sm text-muted">{tx({ ru: "Поисковик", en: "Search engine", kk: "Іздеуіш" })}</p>
    <div className="mt-1.5">{engines}</div>
    {row(tx({ ru: "Поиск в интернете", en: "Web search", kk: "Интернеттен іздеу" }), tx({ ru: "Проверять актуальные данные и открывать сайты.", en: "Verify current information and open websites.", kk: "Өзекті деректерді тексеру және сайттарды ашу." }), prefs.web, value => save({ ...prefs, web: value }))}
    {prefs.web && row(tx({ ru: "Резервные поисковики", en: "Backup search engines", kk: "Резервтік іздеу жүйелері" }), tx({ ru: "Попробовать другой поисковик, если выбранный недоступен или ничего не нашёл.", en: "Try another search engine if the selected one fails or finds nothing.", kk: "Таңдалған жүйе қолжетімсіз болса немесе нәтиже таппаса, басқасын қолдану." }), prefs.fallback, value => save({ ...prefs, fallback: value }))}
    {row(tx({ ru: "Генерация изображений", en: "Image generation", kk: "Кескін жасау" }), tx({ ru: "Создавать изображения в вашем аккаунте.", en: "Create images in your account.", kk: "Аккаунтыңызда кескіндер жасау." }), prefs.image, value => save({ ...prefs, image: value }))}
    {row(tx({ ru: "Доступ к Диску и Мегадиску", en: "Disk and Mega Disk access", kk: "Диск пен Мегадискіге қолжетім" }), tx({
      ru: "Агент может читать личные файлы и создавать новые. Содержимое прочитанных файлов передаётся провайдеру выбранной модели. Для отчётов из интернета агент сохраняет подтверждённые отрывки и ссылки.",
      en: "The agent can read personal files and create new ones. Read files are shared with the selected model provider. Web reports include verified excerpts and links.",
      kk: "Агент жеке файлдарды оқып, жаңа файлдар жасай алады. Оқылған файлдар таңдалған модель провайдеріне жіберіледі. Веб-есепте тексерілген үзінділер мен сілтемелер сақталады.",
    }), prefs.files, value => save({ ...prefs, files: value }))}
    <p className="mt-3 border-t border-line pt-3 text-sm font-medium">{tx({ ru: "Когда создавать файлы", en: "When to create files", kk: "Файлды қашан жасау керек" })}</p>
    <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-2xl border border-line bg-bg p-1" role="group" aria-label={tx({ru:"Режим записи файлов",en:"File writing mode",kk:"Файл жазу режимі"})}>
      {(["auto", "ask"] as const).map(mode => <button key={mode} type="button" aria-pressed={prefs.autonomy === mode}
        onClick={() => save({ ...prefs, autonomy: mode })} className={cn("press min-h-11 rounded-xl px-2 text-sm", prefs.autonomy === mode ? "bg-accent/15 font-semibold text-accent" : "text-muted")}>
        {mode === "auto" ? tx({ru:"Автоматически",en:"Automatic",kk:"Автоматты"}) : tx({ru:"По явной просьбе",en:"On explicit request",kk:"Нақты сұрау бойынша"})}
      </button>)}
    </div>
  </Group>;
}
