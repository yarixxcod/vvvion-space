import * as Popover from "@radix-ui/react-popover";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { availableReasoning, type ReasoningCapability, type ReasoningChoice } from "@/lib/ai/reasoning";
import { pastedFiles } from "@/lib/clipboard-images";
import { StickerPicker } from "@/components/yaronetic/sticker-picker";
import { stickerBody } from "@/lib/stickers";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AlignLeft,
  ArrowLeft,
  Clapperboard,
  Smile,
  ArrowUp,
  AudioLines,
  Cpu,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Globe,
  ImageIcon,
  MessageCircleQuestion,
  Paperclip,
  Plus,
  Square,
  UserRound,
  X,
  Bot,
} from "lucide-react";
import { toast } from "sonner";
import { MicButton } from "@/components/yaronetic/mic-button";
import { LimitRing } from "@/components/yaronetic/limit-ring";
import { attachmentQueue, composerSubmitKey } from "@/lib/ai/composer-input";
import { CHAT_FILE_COUNT, CHAT_FILE_MAX, pasteAsFile, readChatFile } from "@/lib/ai/attach";
import { uploadChatFile } from "@/lib/social/circle-upload";
import { FileTile } from "@/components/yaronetic/file-tile";
import { UploadMeter, type UploadView } from "@/components/yaronetic/upload-meter";
import type { ChatFile } from "@/lib/ai/types";
import { cn } from "@/lib/utils";
import { ui, type Lang } from "@/lib/i18n";
import { useLang } from "@/lib/lang";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import "./composer-settings.css";
import "./composer-desktop.css";
import "./composer-calm.css";

const SETTINGS = {
  ru: { add: "Добавить к вопросу", context: "Контекст", format: "Формат ответа", defaultRole: "По умолчанию", choose: "Выбрать" },
  en: { add: "Add to the question", context: "Context", format: "Response format", defaultRole: "Default", choose: "Choose" },
  kk: { add: "Сұраққа қосу", context: "Мәтінмән", format: "Жауап пішімі", defaultRole: "Әдепкі", choose: "Таңдау" },
};


const DESKTOP = {
  ru: { title: "Настройки ответа", format: "Формат", preset: "Выбрать пресет" },
  en: { title: "Response settings", format: "Format", preset: "Choose a preset" },
  kk: { title: "Жауап баптаулары", format: "Пішім", preset: "Дайын рөл таңдау" },
};


const REASONING_LABELS = {
  ru: { title: "Рассуждение", auto: "Авто", off: "Выкл.", low: "Низкий", medium: "Средний", high: "Высокий", xhigh: "Очень высокий", max: "Максимум", unsupported: "Уровень недоступен" },
  en: { title: "Reasoning", auto: "Auto", off: "Off", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Maximum", unsupported: "No reasoning control" },
  kk: { title: "Ойлау", auto: "Авто", off: "Өшірулі", low: "Төмен", medium: "Орташа", high: "Жоғары", xhigh: "Өте жоғары", max: "Ең жоғары", unsupported: "Деңгейді таңдау қолжетімсіз" },
};

function chatReasoningBadge(lang: Lang, choice: ReasoningChoice): string {
  return choice === "off" ? { ru: "Быстрая", en: "Quick", kk: "Жылдам" }[lang] : REASONING_LABELS[lang][choice];
}

function ReasoningSelect({ lang, capability, value, onChange, disabled, sheet = false }: {
  lang: Lang; capability: ReasoningCapability; value: ReasoningChoice;
  onChange: (value: ReasoningChoice) => void; disabled: boolean; sheet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const labels = REASONING_LABELS[lang];
  const choices = availableReasoning(capability);
  useEffect(() => {
    if (open) return pushBackLayer(() => setOpen(false));
  }, [open]);
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" disabled={disabled || choices.length < 2}
          aria-label={`${labels.title} · ${choices.length ? labels[value] : labels.unsupported}`}
          className={cn(sheet ? "press cs-action cs-action--reasoning" : "press flex h-11 min-w-0 items-center gap-1.5 rounded-xl border border-line bg-bg px-2.5 text-sm text-fg hover:bg-subtle data-[state=open]:border-accent/55 data-[state=open]:bg-accent/10 disabled:opacity-55")}>
          <Brain aria-hidden="true" className={cn("size-4 shrink-0", !sheet && "text-accent")} />
          <span className={cn("min-w-0 truncate", !sheet && "flex-1 text-left")}>{choices.length ? labels[value] : labels.unsupported}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="center" sideOffset={8} collisionPadding={12} data-reasoning-menu
          className="vv-reasoning-menu z-[95] max-h-[var(--radix-dropdown-menu-content-available-height)] w-56 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-line bg-elev p-1.5 text-fg shadow-[var(--shadow)]">
          <DropdownMenu.Label className="px-2.5 py-2 text-xs font-medium text-muted">{labels.title}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={value} onValueChange={(next) => {
            if (next !== value) haptic("selection");
            onChange(next as ReasoningChoice);
          }}>
            {choices.map((choice) => (
              <DropdownMenu.RadioItem key={choice} value={choice}
                className="flex min-h-10 cursor-pointer select-none items-center justify-between gap-3 rounded-xl px-2.5 text-sm outline-none data-[state=checked]:bg-accent/12 data-[state=checked]:text-fg data-[highlighted]:bg-subtle">
                {labels[choice]}
                <DropdownMenu.ItemIndicator><Check aria-hidden="true" className="size-4 text-accent" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function Composer({
  value,
  onChange,
  onSend,
  onSticker,
  onStop,
  streaming,
  disabled,
  placeholder,
  imageMode,
  webMode,
  scenarioMode=false,
  jobMode = false,
  onJobMode,
  onScenarioMode,
  onImageMode,
  onWebMode,
  files,
  onFiles,
  reasoning,
  onReasoning,
  reasoningCapability,
  ask,
  onAsk,
  modelSlot,
  sectionOpen = false,
  roleSlot,
  roleLabel,
  roleFace,
  desktopModelLabel,
  statusSlot,
  captureFiles = true,
  onCall,
  dictationScope,
  limitsOf,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onSticker?: (body: string) => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder: string;
  imageMode: boolean;
  webMode: boolean;
  scenarioMode?:boolean;
  jobMode?: boolean;
  onJobMode?: (value: boolean) => void;
  onScenarioMode?:(value:boolean)=>void;
  onImageMode: (value: boolean) => void;
  onWebMode: (value: boolean) => void;
  files: ChatFile[];
  onFiles: (files: ChatFile[]) => void;
  reasoning?: ReasoningChoice;
  onReasoning?: (value: ReasoningChoice) => void;
  reasoningCapability?: ReasoningCapability;
  ask?: boolean;
  onAsk?: (value: boolean) => void;
  modelSlot?: ReactNode | ((badge: string | undefined, desktop?: boolean) => ReactNode);
  sectionOpen?: boolean;
  /** The account whose AI limits the ring shows; without it there is no ring. */
  limitsOf?: string;
  roleSlot?: ReactNode | ((close: () => void, roomy?: boolean) => ReactNode);
  roleLabel?: string;
  roleFace?: string;
  desktopModelLabel: string;
  statusSlot?: ReactNode;
  captureFiles?: boolean;
  onCall?: () => void;
  /** The same per-account consent as in Settings: the assistant may answer with a short voice message. */
  dictationScope?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const sentAt = useRef(0);
  const filesRef = useRef(files);
  filesRef.current = files;
  const queue = useRef(attachmentQueue());
  const pendingRef = useRef(0);
  const cancelled = useRef(0);
  const alive = useRef(true);
  const [processing, setProcessing] = useState(false);
  const [dictating, setDictating] = useState(false);
  const dictatingRef = useRef(false);
  function onDictationBusy(busy: boolean) {
    dictatingRef.current = busy;
    setDictating(busy);
  }
  useEffect(() => {
    const cancellation = cancelled;
    alive.current = true;
    return () => {
      alive.current = false;
      cancellation.current++;
      uploadAbort.current?.abort();
    };
  }, []);
  function changeFiles(next: ChatFile[]) {
    filesRef.current = next;
    onFiles(next);
  }
  function cancelUpload() {
    cancelled.current++;
    uploadAbort.current?.abort();
  }

  const [upload, setUpload] = useState<UploadView | null>(null);
  /** The sheet of a phone: what goes with the question ("add") or who answers it ("model"). */
  const [more, setMore] = useState<false | "add" | "model">(false);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const desktopContent = useRef<HTMLDivElement>(null);
  const desktopRoleOpen = useRef(false);
  useEffect(() => { if (sectionOpen) { setMore(false); setDesktopOpen(false); } }, [sectionOpen]);
  const [roleView, setRoleView] = useState(false);
  const closeMore = useCallback(() => setMore(false), []);
  const exitRoleView = useCallback(() => setRoleView(false), []);
  const [stickers, setStickers] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 64rem)");
    const onChange = () => {
      if (mq.matches) setMore(false);
      else setDesktopOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    if (!desktopOpen) return;
    if (roleView) desktopContent.current?.querySelector<HTMLElement>("[data-cs-back]")?.focus();
    else if (desktopRoleOpen.current) desktopContent.current?.querySelector<HTMLElement>("[data-cs-role]")?.focus();
    desktopRoleOpen.current = roleView;
  }, [desktopOpen, roleView]);
  const lang = useLang();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resize = () => {
      el.style.height = "0px";
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const cap = Math.min(200, viewportHeight * 0.3);
      el.style.height = `${Math.min(el.scrollHeight, cap)}px`;
    };
    resize();
    window.visualViewport?.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    return () => {
      window.visualViewport?.removeEventListener("resize", resize);
      window.removeEventListener("resize", resize);
    };
  }, [value]);

  function fire() {
    const now = Date.now();
    if (now - sentAt.current < 350) return;
    if (streaming || disabled || pendingRef.current || dictatingRef.current) return;
    if (!value.trim() && files.length === 0) return;
    sentAt.current = now;
    onSend();
    ref.current?.focus();
  }

  const empty = !value.trim() && files.length === 0;

  function takeFiles(list: File[]) {
    if (disabled || !captureFiles) return Promise.resolve(0);
    const generation = cancelled.current;
    pendingRef.current++;
    setProcessing(true);
    return queue.current(async () => {
      let added = 0;
      try {
        for (const file of list) {
          if (!alive.current || generation !== cancelled.current) break;
          if (filesRef.current.length >= CHAT_FILE_COUNT) {
            toast(ui(lang, "tooManyFiles"));
            break;
          }
          if (file.size > CHAT_FILE_MAX) {
            toast.error(ui(lang, "fileTooBig"));
            continue;
          }
          const ctrl = new AbortController();
          uploadAbort.current = ctrl;
          setUpload({ name: file.name, file, ratio: 0, loaded: 0, total: file.size });
          try {
            const read = await readChatFile(file);
            ctrl.signal.throwIfAborted();
            if (read.kind === "file") {
              const saved = await uploadChatFile(
                file,
                (tick) => {
                  if (alive.current) setUpload({ name: file.name, file, ...tick });
                },
                ctrl.signal,
              );
              read.id = saved.id;
              read.url = `/api/circle-file/${saved.id}`;
            } else if (read.kind === "text") {
              // Its words are already in the question; the file itself goes to the Disk. A guest or a full Disk does not stop the question.
              const saved = await uploadChatFile(file, (tick) => { if (alive.current) setUpload({ name: file.name, file, ...tick }); }, ctrl.signal).catch(() => null);
              if (saved) read.url = `/api/circle-file/${saved.id}`;
            }
            ctrl.signal.throwIfAborted();
            if (!alive.current || generation !== cancelled.current) break;
            changeFiles([...filesRef.current, read].slice(0, CHAT_FILE_COUNT));
            added++;
          } catch (err) {
            if (!ctrl.signal.aborted && alive.current)
              toast.error(err instanceof Error ? err.message : ui(lang, "fileRejected"));
          } finally {
            uploadAbort.current = null;
          }
        }
        return added;
      } finally {
        pendingRef.current--;
        if (alive.current) {
          setProcessing(pendingRef.current > 0);
          setUpload(null);
        }
      }
    });
  }
  const locked = Boolean(disabled || streaming || processing);
  const attachLocked = Boolean(disabled || processing);
  const toolClass =
    "composer-tool press inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-muted transition-colors hover:bg-subtle hover:text-fg disabled:opacity-40";

  const formatLabel = ui(lang, imageMode ? "image" : scenarioMode ? "scenario" : "composerText");

  function settingsBody(part: "all" | "add" | "model") {
    const desktop = part === "all";
    return roleView ? (
      typeof roleSlot === "function" ? roleSlot(() => { if (desktop) setRoleView(false); else setMore(false); }, true) : roleSlot
    ) : (
      <div className="cs-body" data-composer-sheet={desktop ? undefined : ""}>
        {part === "add" && ((!imageMode && captureFiles) || onCall) ? (
          <div className="cs-shortcuts">
            {!imageMode && captureFiles ? <SheetButton icon={<Paperclip />} label={ui(lang, "composerFile")} disabled={attachLocked || files.length >= CHAT_FILE_COUNT} onClick={() => { setMore(false); fileRef.current?.click(); }} /> : null}
            {onCall ? <SheetButton icon={<AudioLines />} label={ui(lang, "composerCall")} disabled={locked} onClick={() => { setMore(false); onCall(); }} /> : null}
          </div>
        ) : null}
        {part !== "add" && (modelSlot || roleSlot) ? (
          <section aria-label={SETTINGS[lang].context}>
            <div className="cs-context">
              {typeof modelSlot === "function" ? modelSlot(!imageMode && reasoningCapability && availableReasoning(reasoningCapability).length > 0 ? chatReasoningBadge(lang, reasoning ?? "auto") : undefined, desktop) : modelSlot}
              {roleSlot ? (
                <button data-cs-role type="button" className="press cs-context-row" disabled={locked} onClick={() => setRoleView(true)}>
                  <span className="cs-context-icon">{roleFace ? <img src={roleFace} alt="" className="size-full rounded-full object-cover" /> : <UserRound aria-hidden="true" />}</span>
                  <span className="cs-context-main">
                    <span className="cs-context-label">{ui(lang, "composerRole")}</span>
                    <strong>{roleLabel || SETTINGS[lang].defaultRole}</strong>
                  </span>
                  <span className="cs-context-hint">{desktop ? DESKTOP[lang].preset : SETTINGS[lang].choose}</span>
                  <ChevronRight aria-hidden="true" className="cs-chevron" />
                </button>
              ) : null}
            </div>
          </section>
        ) : null}
        {part === "model" ? null : <section aria-label={SETTINGS[lang].format}>
          <h3 className="cs-caption">{desktop ? DESKTOP[lang].format : SETTINGS[lang].format}</h3>
          <div className="cs-segments" role="group" aria-label={SETTINGS[lang].format}>
            <SheetButton icon={<AlignLeft />} label={ui(lang, "composerText")} pressed={!imageMode && !scenarioMode} disabled={locked} onClick={() => { onImageMode(false); onScenarioMode?.(false); }} />
            <SheetButton icon={<ImageIcon />} label={ui(lang, "image")} pressed={imageMode} disabled={locked} onClick={() => { onScenarioMode?.(false); onImageMode(true); }} />
            {onScenarioMode ? <SheetButton icon={<Clapperboard />} label={ui(lang, "scenario")} pressed={scenarioMode} disabled={locked} onClick={() => { onImageMode(false); onScenarioMode(true); }} /> : null}
          </div>
        </section>}
        <div className="cs-toggles">
          {part === "model" ? null : <>
          {onJobMode ? <SheetButton icon={<Bot />} label={ui(lang, "composerAgent")} ariaLabel={ui(lang, "agentMode")} pressed={jobMode} disabled={locked} onClick={() => onJobMode(!jobMode)} /> : null}
          <SheetButton icon={<Globe />} label={ui(lang, "composerSearch")} ariaLabel={ui(lang, "webSearch")} pressed={webMode} disabled={locked} onClick={() => onWebMode(!webMode)} />
          </>}
          {part !== "add" && onReasoning && reasoningCapability ? <ReasoningSelect sheet lang={lang} capability={reasoningCapability} value={reasoning ?? "auto"} onChange={onReasoning} disabled={locked} /> : null}
          {part !== "model" && onAsk ? <SheetButton icon={<MessageCircleQuestion />} label={ui(lang, "composerQuestions")} ariaLabel={ui(lang, ask ? "askOn" : "askOff")} pressed={Boolean(ask)} disabled={locked} onClick={() => onAsk(!ask)} /> : null}
        </div>
      </div>
    );
  }

  const form = (
    <form
      ref={formRef}
      data-vv-upload=""
      data-tour="composer"
      className="composer-surface dc-composer relative min-w-0 rounded-[1.6rem] border border-line bg-elev p-2 shadow-[var(--shadow)] transition-[border-color,box-shadow] duration-200 focus-within:border-line-strong lg:rounded-3xl lg:p-2"
      onDragOver={(event) => {
        if (captureFiles && event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = attachLocked ? "none" : "copy";
        }
      }}
      onDrop={(event) => {
        if (!captureFiles || !event.dataTransfer.files.length) return;
        event.preventDefault();
        event.stopPropagation();
        if (!attachLocked) void takeFiles([...event.dataTransfer.files]);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        fire();
      }}
    >
      {stickers && onSticker ? (
        <div className="mb-2">
          <StickerPicker
            ai
            disabled={locked}
            onClose={() => setStickers(false)}
            onPick={(code) => {
              setStickers(false);
              onSticker(stickerBody(code));
            }}
          />
        </div>
      ) : null}
      {files.length > 0 || upload ? (
        <div className="ft-row">
          {files.map((file) => <FileTile key={file.id} name={file.name} mime={file.mime} size={file.size} src={file.kind === "image" ? file.dataUrl || file.url : null}
            view={file.url || file.dataUrl || (file.text ? { text: file.text } : null)}
            onEdit={(next) => void readChatFile(next).then((read) => changeFiles(filesRef.current.map((item) => item.id === file.id ? read : item)), (error: unknown) => toast.error(error instanceof Error ? error.message : ui(lang, "fileRejected")))}
            onRemove={() => changeFiles(filesRef.current.filter((item) => item.id !== file.id))} />)}
          {upload ? <UploadMeter view={upload} onCancel={cancelUpload} /> : null}
        </div>
      ) : null}
      {imageMode || webMode || scenarioMode || jobMode ? (
        <div className={cn("mb-1 flex flex-wrap gap-1 px-1", !jobMode && "lg:hidden")}>
          {jobMode ? <button type="button" className="press inline-flex min-h-8 items-center gap-1 rounded-full border border-accent bg-subtle px-2 text-xs" onClick={() => onJobMode?.(false)}><Bot className="size-3.5" />{ui(lang, "agentMode")}<X className="size-3" /></button> : null}
          {webMode ? (
            <button
              type="button"
              className="press inline-flex h-8 items-center gap-1 rounded-full border border-accent bg-subtle px-2 text-xs"
              onClick={() => onWebMode(false)}
            >
              {ui(lang, "web")}
              <X className="size-3" />
            </button>
          ) : null}
          {scenarioMode?<button type="button" className="press inline-flex min-h-8 items-center gap-1 rounded-full border border-accent bg-subtle px-2 text-xs" onClick={()=>onScenarioMode?.(false)}><Clapperboard className="size-3.5"/>{ui(lang,"scenario")}<X className="size-3"/></button>:null}
          {imageMode ? (
            <button
              type="button"
              className="press inline-flex h-8 items-center gap-1 rounded-full border border-accent bg-subtle px-2 text-xs"
              onClick={() => onImageMode(false)}
            >
              {ui(lang, "image")}
              <X className="size-3" />
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="dc-input-row flex flex-col gap-1 lg:flex-row lg:items-end">
        <textarea
          ref={ref}
          id="composer"
          rows={1}
          value={value}
          disabled={disabled}
          aria-label={ui(lang, "messageAria")}
          placeholder={placeholder}
          className="max-h-[min(200px,30dvh)] min-h-11 w-full min-w-0 resize-none rounded-2xl border-0 bg-transparent px-3 py-2.5 text-base shadow-none outline-none ring-0 placeholder:text-faint focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 disabled:opacity-60 lg:min-h-14 lg:flex-1"
          onChange={(event) => onChange(event.target.value)}
          onPaste={(event) => {
            const data = event.clipboardData;
            if (!data || !captureFiles) return;
            const pasted = pastedFiles(data);
            if (pasted.length) {
              event.preventDefault();
              event.stopPropagation();
              if (!attachLocked) void takeFiles(pasted);
              return;
            }
            const text = data.getData("text/plain");
            if (!pasteAsFile(text) || locked) return;
            event.preventDefault();
            const file = new File([text], ui(lang,"composerPasteName"), { type: "text/plain" });
            void takeFiles([file]).then((added) => {
              if (added) toast(ui(lang,"composerPasteNote"));
            });
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape" && (more || desktopOpen)) {
              event.preventDefault();
              setMore(false);
              setDesktopOpen(false);
              return;
            }
            if (event.key === "Escape" && streaming) {
              event.preventDefault();
              onStop();
              return;
            }
            if (
              composerSubmitKey(
                {
                  key: event.key,
                  shiftKey: event.shiftKey,
                  ctrlKey: event.ctrlKey,
                  metaKey: event.metaKey,
                  keyCode: event.keyCode,
                  isComposing: event.nativeEvent.isComposing,
                },
                window.matchMedia("(pointer: coarse)").matches,
              )
            ) {
              event.preventDefault();
              fire();
            }
          }}
        />
        <div className="flex w-full items-center gap-1 lg:hidden" data-composer-actions>
          <div className="lg:hidden">
            <button
              type="button"
              data-tour="composer-add"
              className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-subtle text-fg"
              aria-label={SETTINGS[lang].add}
              aria-haspopup="dialog"
              aria-expanded={more === "add"}
              onClick={() => {
                setDesktopOpen(false);
                setRoleView(false);
                setMore((v) => v === "add" ? false : "add");
              }}
            >
              <Plus className="size-5" strokeWidth={1.8} />
            </button>
          </div>
          {onSticker && !imageMode ? (
            <button
              type="button"
              className={cn(
                toolClass,
                "rounded-full border-transparent bg-transparent lg:mb-1 lg:rounded-xl",
                stickers && "border-accent/30 bg-accent/10 text-accent",
              )}
              aria-label={ui(lang,"composerStickers")}
              aria-pressed={stickers}
              disabled={locked}
              onClick={() => setStickers((v) => !v)}
            >
              <Smile className="size-5" />
            </button>
          ) : null}
          {dictating ? null : (
            <button type="button" className="press cc-model" aria-haspopup="dialog" aria-expanded={more === "model"} aria-label={`${DESKTOP[lang].title}: ${desktopModelLabel}`}
              onClick={() => { setDesktopOpen(false); setRoleView(false); setMore("model"); }}>
              <span>{desktopModelLabel}</span><ChevronDown aria-hidden="true" />
            </button>
          )}
          {limitsOf && !dictating ? <LimitRing userId={limitsOf} busy={streaming} /> : null}
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:hidden">
            {!streaming ? <MicButton key={`mobile:${dictationScope ?? ""}`} className="rounded-full" value={value} onChange={onChange} disabled={locked || sectionOpen} onBusy={onDictationBusy} onCall={onCall} /> : null}
            {streaming ? (
              <button type="button" className="press grid size-11 place-items-center rounded-full bg-fg text-bg" onClick={onStop} aria-label={ui(lang, "stop")}>
                <Square className="size-3.5 fill-current" />
              </button>
            ) : empty && onCall && !dictating ? (
              <button type="button" className="press grid size-11 place-items-center rounded-full bg-fg text-bg disabled:opacity-40" disabled={locked}
                aria-label={ui(lang, "composerCall")} title={ui(lang, "composerCall")} onClick={onCall}>
                <AudioLines className="size-5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={disabled || processing || empty || dictating}
                className="press grid size-11 place-items-center rounded-full bg-accent text-accent-fg disabled:opacity-40"
                aria-label={ui(lang, "send")}
                onClick={(event) => {
                  event.preventDefault();
                  fire();
                }}
              >
                <ArrowUp className="size-5" />
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="dc-toolbar hidden lg:flex">
        <div className="dc-icons">
          {!imageMode && captureFiles ? (
            <button type="button" className="press dc-icon" aria-label={ui(lang,"attach")} title={ui(lang,"attach")}
              disabled={attachLocked || files.length >= CHAT_FILE_COUNT} onClick={() => fileRef.current?.click()}>
              <Plus aria-hidden="true" />
            </button>
          ) : null}
          {onSticker && !imageMode ? (
            <button type="button" className="press dc-icon" aria-label={ui(lang,"composerStickers")} title={ui(lang,"composerStickers")}
              aria-pressed={stickers} disabled={locked} onClick={() => setStickers((v) => !v)}><Smile aria-hidden="true" /></button>
          ) : null}
        </div>
        <div className="dc-quick">
          <SheetButton icon={<Globe />} label={ui(lang,"composerSearch")} ariaLabel={ui(lang,"webSearch")}
            pressed={webMode} disabled={locked} onClick={() => onWebMode(!webMode)} />
          {onAsk ? <SheetButton icon={<MessageCircleQuestion />} label={ui(lang,"composerQuestions")}
            ariaLabel={ui(lang, ask ? "askOn" : "askOff")} pressed={Boolean(ask)} disabled={locked} onClick={() => onAsk(!ask)} /> : null}
        </div>
        <Popover.Trigger asChild>
          <button type="button" className="press dc-model-trigger" data-tour="answer-settings" aria-label={`${DESKTOP[lang].title}: ${desktopModelLabel}, ${formatLabel}`}>
            <Cpu aria-hidden="true" /><span className="dc-model-name">{desktopModelLabel}</span>
            <span className="dc-current-format" aria-hidden="true">· <span>{formatLabel}</span></span>
            <ChevronDown className="dc-caret" aria-hidden="true" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content ref={desktopContent} className="dc-popover" side="top" align="end" sideOffset={16}
            collisionPadding={16} aria-label={roleView ? ui(lang,"composerRoleTitle") : DESKTOP[lang].title}
            onInteractOutside={(event) => {
              const target = event.target;
              if (target instanceof Element && target.closest("[data-dc-nested], [data-reasoning-menu]")) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (document.querySelector("[data-dc-nested], [data-reasoning-menu]")) { event.preventDefault(); return; }
              if (roleView) { event.preventDefault(); setRoleView(false); }
            }}>
            <header className="dc-popover-head">
              {roleView ? <button type="button" className="press dc-close" data-cs-back aria-label={ui(lang,"composerBack")} onClick={exitRoleView}><ArrowLeft aria-hidden="true" /></button> : null}
              <h2>{roleView ? ui(lang,"composerRoleTitle") : DESKTOP[lang].title}</h2>
              <kbd aria-hidden="true">Esc</kbd>
              <Popover.Close asChild>
                <button type="button" className="press dc-close" aria-label={ui(lang,"close")}><X aria-hidden="true" /></button>
              </Popover.Close>
            </header>
            {settingsBody("all")}
          </Popover.Content>
        </Popover.Portal>
        <span className="dc-status">{statusSlot}</span>
        {limitsOf ? <LimitRing userId={limitsOf} busy={streaming} /> : null}
        <MicButton key={`desktop:${dictationScope ?? ""}`} className="dc-icon dc-mic" value={value} onChange={onChange} disabled={locked || sectionOpen} onBusy={onDictationBusy} onCall={onCall} />
        {streaming ? (
          <button type="button" className="press dc-submit" aria-label={ui(lang,"stop")} title={`${ui(lang,"stop")} · Esc`} onClick={onStop}>
            <Square className="size-3.5 fill-current" aria-hidden="true" />
          </button>
        ) : empty && onCall && !dictating ? (
          <button type="button" className="press dc-submit" disabled={locked} aria-label={ui(lang,"composerCall")} title={ui(lang,"composerCall")} onClick={onCall}>
            <AudioLines className="size-5" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="press dc-submit dc-send" disabled={disabled || processing || empty || dictating}
            aria-label={ui(lang,"send")} title={ui(lang,"send")}><ArrowUp className="size-5" aria-hidden="true" /></button>
        )}
      </div>
      {captureFiles ? (
        <input
          ref={fileRef}
          id="chat-file"
          type="file"
          className="hidden"
          multiple
          onChange={(event) => {
            const list = event.target.files;
            if (!list?.length) return;
            void takeFiles([...list]);
            event.target.value = "";
          }}
        />
      ) : null}
      {more && !sectionOpen ? (
        <MoreSheet title={more === "add" ? SETTINGS[lang].add : ui(lang, "composerModel")} onClose={closeMore} onBack={roleView ? exitRoleView : undefined}>
          {settingsBody(more)}
        </MoreSheet>
      ) : null}
    </form>
  );

  return (
    <Popover.Root open={desktopOpen} onOpenChange={(open) => {
      if (open) { setMore(false); setRoleView(false); desktopRoleOpen.current = false; }
      setDesktopOpen(open);
    }}>
      <Popover.Anchor asChild>{form}</Popover.Anchor>
    </Popover.Root>
  );
}

function SheetButton({icon,label,ariaLabel,pressed,disabled,onClick}:{icon?:ReactNode;label:string;ariaLabel?:string;pressed?:boolean;disabled?:boolean;onClick:()=>void}) {
  return <button type="button" aria-label={ariaLabel || label} aria-pressed={pressed} disabled={disabled} onClick={onClick} className="press cs-action">{icon ? <span aria-hidden="true" className="cs-action-icon">{icon}</span> : null}<span>{label}</span></button>;
}

function MoreSheet({ title, onClose, onBack, children }: { title: string; onClose: () => void; onBack?: () => void; children: ReactNode }) {
  const lang = useLang();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const startX = useRef(0);
  const startT = useRef(0);
  const dragging = useRef(false);
  useEffect(() => setNode(document.body), []);
  useEffect(() => {
    if (!node) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => previous?.focus();
  }, [node]);
  const hasBack = Boolean(onBack);
  const previousBack = useRef(false);
  useEffect(() => {
    if (hasBack) sheetRef.current?.querySelector<HTMLElement>("[data-cs-back]")?.focus();
    else if (previousBack.current) sheetRef.current?.querySelector<HTMLElement>("[data-cs-role]")?.focus();
    previousBack.current = hasBack;
  }, [hasBack]);
  useEffect(() => {
    if (!node) return;
    const goBack = onBack ?? onClose;
    const popLayer = pushBackLayer(goBack);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("[data-cs-model-popup], [data-reasoning-menu]")) return;
      if (event.key === "Escape") { event.preventDefault(); goBack(); }
      if (event.key !== "Tab") return;
      const items = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex="0"]') ?? [])
        .filter((element) => element.getClientRects().length > 0);
      const ends = [items[0], items.at(-1)];
      const edge = ends[event.shiftKey ? 0 : 1];
      if (edge && (document.activeElement === edge || !sheetRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        ends[event.shiftKey ? 1 : 0]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => { popLayer(); window.removeEventListener("keydown", onKey); };
  }, [node, onBack, onClose]);
  if (!node) return null;
  return createPortal(
    <div
      className="vv-sheet-scrim cs-scrim"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={onBack ? ui(lang, "composerRoleTitle") : title}
        className="vv-sheet vv-enter cs-panel"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="cs-grip" aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              /* the sheet is already gone */
            }
            startY.current = event.clientY;
            startX.current = event.clientX;
            startT.current = performance.now();
            dragging.current = true;
          }}
          onPointerUp={(event) => {
            if (!dragging.current) return;
            dragging.current = false;
            const dy = event.clientY - startY.current;
            const dx = event.clientX - startX.current;
            const dt = Math.max(1, performance.now() - startT.current);
            if (Math.abs(dx) > 24) return;
            if ((dy >= 96 && dy / dt >= 0.4) || dy >= 160) onClose();
          }}
          onPointerCancel={() => {
            dragging.current = false;
          }}
        >
          <span />
        </div>
        <div className="cs-header">
          {onBack ? <button type="button" className="press cs-close" data-cs-back aria-label={ui(lang, "composerBack")} onClick={onBack}><ArrowLeft aria-hidden="true" /></button> : null}
          <h2>{onBack ? ui(lang, "composerRoleTitle") : title}</h2>
          <button
            type="button"
            className="press cs-close"
            aria-label={ui(lang,"close")}
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    node,
  );
}
