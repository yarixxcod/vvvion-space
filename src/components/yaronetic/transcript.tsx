import { VoicePlayer, isVoiceAudio } from "./voice-player";
import { FreeChatQuotaCard } from "./free-chat-quota-card";
import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useLang, useTx } from "@/lib/lang";
import { busyModelNotice, isProviderNotice } from "@/lib/ai/provider-notice";
import {LinkText, LinkPreviews} from "./chat-link";
import {markdownPlainText} from "@/lib/ai/plain-text";
import { ChatImage } from "./chat-image";
import {StickerImage} from "@/components/yaronetic/sticker-picker";
import { MessageReactions } from "@/components/yaronetic/message-reactions";
import { MessageAction, MessageActionMenu } from "@/components/yaronetic/message-action-menu";
import {splitStickerContent} from "@/lib/stickers";
import { SearchEvidence } from "./search-evidence";
import { CatalogArt } from "@/components/yaronetic/catalog-art";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertCircle, ArrowDown, Check, ChevronDown, Copy, FileSearch, FileText, FolderPlus, Globe, Pencil, Image as ImageIcon, Info, Loader2, Reply, RefreshCw, Search, Square, TextSelect, Trash2, Volume2 } from "lucide-react";
import { loadableImageUrl } from "@/lib/social/disk-path";
import type { ChatMessage, Usage } from "@/lib/ai/types";
import { Markdown } from "@/components/yaronetic/markdown";
import { copyText } from "@/lib/copy-text";
import { stripChatCards } from "@/lib/ai/chat-card-fences";
import { SelectText } from "@/components/yaronetic/select-text";
import { looksLikeAscii } from "@/lib/ascii";
import { replaceStickerTokens } from "@/lib/stickers";
import { chatReactionIds, chatReactions, peelModelReaction, type ChatReaction } from "@/lib/ai/question-like";
import { ModelFace, usePassingMood, type FaceVariant } from "@/components/yaronetic/model-face";
import { ThinkingStatus } from "@/components/yaronetic/live-status";
import { formatTime } from "@/lib/format-time";
import { useGestureSurface } from "@/lib/app-back";
import { useSwipe } from "@/lib/gestures/use-swipe";
import { toast } from "sonner";
import { haptic } from "@/lib/haptic";
import "./jump-to-latest.css";

function clock(ts: number) {
  return formatTime(ts);
}

function pictureSrc(url?: string) {
  return loadableImageUrl(url);
}

function usageLine(usage?: Usage) {
  if (!usage) return null;
  const parts: string[] = [];
  if (usage.reasoning_tokens != null) parts.push(`мысли ${usage.reasoning_tokens}`);
  if (usage.prompt_tokens != null) parts.push(`вход ${usage.prompt_tokens}`);
  if (usage.completion_tokens != null) parts.push(`выход ${usage.completion_tokens}`);
  if (usage.total_tokens != null && parts.length === 0) parts.push(`всего ${usage.total_tokens}`);
  return parts.length ? parts.join(" · ") : null;
}

function shownModel(message: ChatMessage, labels: Record<string, string>) {
  const live = message.model ? labels[message.model]?.trim() : "";
  if (live && live !== message.model) return live;
  const stored = message.modelLabel?.trim() || "";
  if (stored && stored !== message.model) return stored;
  return live || stored;
}

export function Transcript({
  messages,
  streaming,
  onRegenerate,
  onResend,
  onDelete,
  onAsk,
  readonly = false,
  diagnostics = false,
  face,
  personaId,
  labels = {},
  continuing = false,
  assistantName = "",
  onQuote,
  onReact,
  onContinue,
  footer,
}: {
  onReact?: (id: string, reaction: ChatReaction) => void;
  messages: ChatMessage[];
  streaming: boolean;
  onRegenerate: (messageId?: string) => void;
  onResend: (messageId: string, next: string) => void;
  onDelete?: (messageId: string) => void;
  onAsk?: (text: string) => void;
  readonly?: boolean;
  diagnostics?: boolean;
  face?: FaceVariant;
  personaId?: string;
  labels?: Record<string, string>;
  continuing?: boolean;
  assistantName?: string;
  onQuote?: (text: string) => void;
  onContinue?: () => void;
  footer?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const jumping = useRef(false);
  const seenUser = useRef<string | null>(null);
  const [away, setAway] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const reduce = useReducedMotion();
  const tx = useTx();
  const modelReactions = new Map<string, ChatReaction>();
  for (const item of messages) {
    if (item.role === "assistant" && item.replyToUserId && item.modelReaction && !item.live && !item.error && !item.stopped) {
      modelReactions.set(item.replyToUserId, item.modelReaction);
    }
  }
  const lastUserId = [...messages].reverse().find((item) => item.role === "user")?.id ?? "";
  const lastAssistantId = [...messages].reverse().find((item) => item.role === "assistant")?.id ?? "";

  useEffect(() => {
    const edit = () => {
      const last = [...messages].reverse().find((item) => item.role === "user" && item.content.trim());
      if (!last) return;
      setEditing(last.id);
      setEditText(last.content);
    };
    window.addEventListener("vvvion-edit-last", edit);
    return () => window.removeEventListener("vvvion-edit-last", edit);
  }, [messages]);

  useEffect(() => {
    const el = scroller.current;
    const box = content.current;
    if (!el || !box) return;
    let frame = 0;
    let timer = 0;
    let pointerHeld = false;
    let moving = false;
    let lastTop = el.scrollTop;
    let lastHeight = el.clientHeight;

    const distanceToEnd = () => Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
    const following = (value: boolean) => {
      stick.current = value;
      setAway(!value);
      el.style.overflowAnchor = value ? "none" : "";
    };
    const pin = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!stick.current || jumping.current || moving || pointerHeld || distanceToEnd() <= 1) return;
        el.scrollTop = el.scrollHeight;
        lastTop = el.scrollTop;
      });
    };
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        moving = false;
        pin();
      }, 180);
    };
    const interruptJump = () => {
      if (!jumping.current) return;
      jumping.current = false;
      el.scrollTo({ top: el.scrollTop, behavior: "instant" });
      following(distanceToEnd() <= 4);
    };
    const start = () => {
      interruptJump();
      pointerHeld = true;
    };
    const end = () => {
      pointerHeld = false;
      settle();
    };
    const input = () => {
      interruptJump();
      moving = true;
      settle();
    };
    const keyInput = (event: KeyboardEvent) => {
      if (event.target !== el || !["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) return;
      input();
    };
    const onScroll = () => {
      const top = el.scrollTop;
      const sameViewport = lastHeight === el.clientHeight;
      const upward = top < lastTop - 1;
      const nearEnd = distanceToEnd() <= 4;
      lastTop = top;
      lastHeight = el.clientHeight;
      if (jumping.current) {
        if (nearEnd) jumping.current = false;
        return;
      }
      if ((!pointerHeld && !moving) || !sameViewport) return;
      moving = true;
      settle();
      if (nearEnd || upward) following(nearEnd);
    };
    const finishJump = () => {
      if (!jumping.current) return;
      jumping.current = false;
      if (stick.current) pin();
    };

    el.style.overflowAnchor = "none";
    pin();
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchend", end, { passive: true });
    el.addEventListener("touchcancel", end, { passive: true });
    const mouseStart = (event: PointerEvent) => { if (event.pointerType !== "touch") start(); };
    const mouseEnd = (event: PointerEvent) => { if (event.pointerType !== "touch" && pointerHeld) end(); };
    el.addEventListener("pointerdown", mouseStart);
    window.addEventListener("pointerup", mouseEnd);
    window.addEventListener("pointercancel", mouseEnd);
    el.addEventListener("wheel", input, { passive: true });
    el.addEventListener("keydown", keyInput);
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", finishJump);
    const observer = new ResizeObserver(() => {
      if (lastHeight !== el.clientHeight) {
        lastHeight = el.clientHeight;
        lastTop = el.scrollTop;
      }
      pin();
    });
    observer.observe(box);
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("pointerdown", mouseStart);
      window.removeEventListener("pointerup", mouseEnd);
      window.removeEventListener("pointercancel", mouseEnd);
      el.removeEventListener("wheel", input);
      el.removeEventListener("keydown", keyInput);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", finishJump);
    };
  }, []);

  useEffect(() => {
    if (!lastUserId || lastUserId === seenUser.current) return;
    const first = seenUser.current === null;
    seenUser.current = lastUserId;
    if (first) return;
    stick.current = true;
    setAway(false);
    const el = scroller.current;
    if (el) {
      jumping.current = false;
      el.style.overflowAnchor = "none";
      el.scrollTop = el.scrollHeight;
    }
  }, [lastUserId]);

  function jump(restoreFocus: boolean) {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    setAway(false);
    el.style.overflowAnchor = "none";
    if (restoreFocus) el.focus({ preventScroll: true });
    jumping.current = !reduce && !motionReduced() && el.scrollHeight - el.clientHeight - el.scrollTop > 4;
    el.scrollTo({ top: el.scrollHeight, behavior: jumping.current ? "smooth" : "instant" });
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} data-chat-transcript tabIndex={0} className="h-full overflow-y-auto overscroll-y-contain">
        <div ref={content} className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-6 lg:max-w-2xl">
          <AnimatePresence initial={false}>
            {messages.map((message, index) => {
              const pending = streaming && index === messages.length - 1 && message.role === "assistant";
              const body = message.role === "assistant" ? peelModelReaction(message.content, pending || Boolean(message.live)) : { text: message.content };
              const visual = splitStickerContent(body.text);
              const shown = { ...message, content: visual.text };
              const next = messages[index + 1];
              const modelReaction = message.role === "user" ? modelReactions.get(message.id)
                ?? (message.praised ? "heart" : undefined)
                ?? (next?.role === "assistant" && !next.replyToUserId && !next.live && !next.stopped && !next.error ? peelModelReaction(next.content).reaction : undefined) : undefined;
              const selected = chatReactions([...(message.reactions ?? []), ...(message.liked ? ["heart"] : [])]);
              const reactions = chatReactionIds.flatMap((reaction) => {
                const mine = selected.includes(reaction);
                const count = Number(mine) + Number(modelReaction === reaction);
                return count ? [{ reaction, count, selected: mine }] : [];
              });
              return (
                <motion.article
                  key={message.id}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className={message.role === "user" ? "msg-row flex justify-end" : pending ? "msg-row msg-live" : "msg-row"}
                >
                  {message.role === "user" ? (visual.text || message.files?.length || visual.stickers.length ? <UserBubble
                      message={shown}
                      reactions={reactions}
                      stickers={visual.stickers}
                      editing={editing === message.id}
                      editText={editText}
                      disabled={streaming}
                      readonly={readonly}
                      onEdit={() => {
                        setEditing(message.id);
                        setEditText(message.content);
                      }}
                      onEditText={setEditText}
                      onCancel={() => setEditing(null)}
                      onSave={() => {
                        const next = editText.trim();
                        if (!next) return;
                        setEditing(null);
                        onResend(message.id, next);
                      }}
                      onDelete={readonly || !onDelete ? undefined : () => onDelete(message.id)}
                      onQuote={onQuote}
                      onReact={!readonly && onReact ? (reaction) => onReact(message.id, reaction) : undefined}
                    /> : null
                  ) : (
                    <AssistantBubble
                      readonly={readonly}
                      diagnostics={diagnostics && !readonly}
                      message={shown}
                      reactions={reactions}
                      stickers={visual.stickers}
                      pending={pending}
                      continuing={continuing && pending}
                      canRegenerate={!readonly && !streaming && !pending}
                      face={face}
                      personaId={personaId}
                      label={shownModel(message, labels)}
                      assistantName={assistantName}
                      onRegenerate={() => onRegenerate(message.id)}
                      onAsk={onAsk}
                      askable={!readonly && !pending && message.id === lastAssistantId && messages[index + 1]?.role !== "user"}
                      askNote={messages[index + 1]?.role === "user" ? messages[index + 1].content : undefined}
                      onDelete={readonly || pending || !onDelete ? undefined : () => onDelete(message.id)}
                      onQuote={onQuote}
                      onContinue={!readonly && !streaming && !pending && !message.error && !message.stopped && message.id === lastAssistantId && onContinue && shown.truncated && messages[index + 1]?.role !== "user" ? onContinue : undefined}
                      onReact={!readonly && onReact && !pending ? (reaction) => onReact(message.id, reaction) : undefined}
                    />
                  )}
                </motion.article>
              );
            })}
          </AnimatePresence>
          {!readonly && !streaming ? footer : null}
        </div>
      </div>
      {away ? (
        <button
          type="button"
          className="vv-jump-latest"
          onClick={(event) => jump(event.detail === 0)}
        >
          <ArrowDown aria-hidden="true" />
          {tx({ ru: "К последнему", en: "Jump to latest", kk: "Соңғы хабарға" })}
        </button>
      ) : null}
    </div>
  );
}

function motionReduced() {
  return document.documentElement.classList.contains("vv-reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function UserBubble({
  message,
  reactions,
  stickers,
  editing,
  editText,
  disabled,
  readonly,
  onEdit,
  onEditText,
  onCancel,
  onSave,
  onDelete,
  onQuote,
  onReact,
}: {
  message: ChatMessage;
  reactions: { reaction: ChatReaction; count: number; selected?: boolean }[];
  stickers: ReturnType<typeof splitStickerContent>["stickers"];
  editing: boolean;
  editText: string;
  disabled: boolean;
  readonly: boolean;
  onEdit: () => void;
  onEditText: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
  onDelete?: () => void;
  onQuote?: (text: string) => void;
  onReact?: (reaction: ChatReaction) => void;
}) {
  const tx = useTx();
  const [pick, setPick] = useState(false);
  const gestures = useGestureSurface();
  const box = useRef<HTMLDivElement>(null);
  const crossed = useRef(false);
  const swipe = useSwipe({
    enabled: gestures && !editing,
    onMove(dx) {
      const x = Math.max(0, Math.min(dx, 96));
      if (box.current && !motionReduced()) box.current.style.transform = `translateX(${x}px)`;
      const hit = dx >= 64;
      if (hit !== crossed.current) {
        crossed.current = hit;
        if (hit) haptic("selection");
      }
    },
    commit: (dx, velocity) => dx >= 64 || velocity >= 0.5,
    onCommit() {
      resetSwipe();
      haptic("light");
      if (message.content) onQuote?.(replaceStickerTokens(message.content).replace(/\s+/g, " ").trim().slice(0, 240));
    },
    onCancel: resetSwipe,
  });
  function resetSwipe() {
    crossed.current = false;
    if (!box.current) return;
    box.current.style.transition = "transform .18s";
    box.current.style.transform = "";
    window.setTimeout(() => {
      if (box.current) box.current.style.transition = "";
    }, 200);
  }
  return (
    <div className="group/msg max-w-[min(100%,36rem)]" {...swipe}>
      <MessageActionMenu align="end" disabled={editing || !(message.content || !readonly || onDelete)}
        footer={!editing && (onReact || reactions.length) ? <MessageReactions align="end" reactions={reactions} onToggle={onReact} /> : undefined}
        body={editing ? (
        <div className="rounded-3xl border border-line bg-subtle p-2">
          <textarea
            value={editText}
            onChange={(event) => onEditText(event.target.value)}
            className="min-h-20 w-full resize-y bg-transparent px-2 py-1 text-base outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="press h-10 rounded-xl px-3 text-sm text-muted" onClick={onCancel}>
              Отмена
            </button>
            <button type="button" className="press h-10 rounded-xl bg-accent px-3 text-sm text-accent-fg" onClick={onSave}>
              Отправить снова
            </button>
          </div>
        </div>
      ) : (<>
        <div
          ref={box}
          className="relative rounded-[1.35rem] rounded-br-md border-0 bg-fg/[0.06] px-4 py-3 shadow-none select-none [-webkit-touch-callout:none]"
        >
          {message.files?.length ? (
            <div className="mb-2 flex flex-col gap-2">
              {message.files.map((file) =>
                (file.kind === "audio" || isVoiceAudio(file.name, file.mime)) && (file.url || file.dataUrl) ? (
                  <VoicePlayer key={file.id} src={(file.url || file.dataUrl)!} name={file.name} bytes={file.size} mine />
                ) : file.kind === "image" && (file.dataUrl || file.url) ? (
                  <ChatImage key={file.id} src={(file.dataUrl || file.url)!} name={file.name} />
                ) : (
                  <span key={file.id} className="rounded-xl border border-line bg-bg px-2 py-1 text-xs">
                    {file.url ? (
                      <a href={file.url} target="_blank" rel="noreferrer">
                        {file.name}
                      </a>
                    ) : (
                      file.name
                    )}
                  </span>
                ),
              )}
            </div>
          ) : null}
          {message.content ? (
            looksLikeAscii(message.content) ? (
              <pre className="ascii-art ascii-in-bubble">{message.content}</pre>
            ) : (
              <p className="whitespace-pre-wrap text-pretty"><LinkText text={replaceStickerTokens(message.content)}/></p>
            )
          ) : null}
        </div>
        <LinkPreviews text={message.content} />
        {stickers.length ? <div className="mt-2 flex flex-wrap gap-2">{stickers.map((code, i) => <StickerImage key={code + "-" + i} code={code} className="size-36 max-w-full" />)}</div> : null}
      </>)}>
        {(close) => <>
          {message.content ? <MessageAction onClick={() => { close(); setPick(true); }}><TextSelect aria-hidden />{tx({ ru: "Выделить", en: "Select text", kk: "Мәтінді таңдау" })}</MessageAction> : null}
          {message.content ? <MessageAction onClick={() => { close(); void copyText(replaceStickerTokens(message.content)); }}><Copy aria-hidden />{tx({ ru: "Скопировать", en: "Copy", kk: "Көшіру" })}</MessageAction> : null}
          {onQuote && message.content ? <MessageAction onClick={() => { close(); onQuote(replaceStickerTokens(message.content).replace(/\s+/g, " ").trim().slice(0, 240)); }}><Reply aria-hidden />{tx({ ru: "Ответить", en: "Reply", kk: "Жауап беру" })}</MessageAction> : null}
          {!readonly ? <MessageAction disabled={disabled} onClick={() => { close(); onEdit(); }}><Pencil aria-hidden />{tx({ ru: "Изменить", en: "Edit", kk: "Өңдеу" })}</MessageAction> : null}
          {onDelete ? <MessageAction danger disabled={disabled} onClick={() => { close(); onDelete(); }}><Trash2 aria-hidden />{tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</MessageAction> : null}
        </>}
      </MessageActionMenu>
      {pick ? <SelectText text={replaceStickerTokens(message.content)} onClose={() => setPick(false)} /> : null}
    </div>
  );
}

function stepWord(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "шаг";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "шага";
  return "шагов";
}

function StepMark({ tool, status }: { tool: string; status: string }) {
  const tone = status === "error" ? "text-danger" : status === "running" ? "text-accent" : "text-muted";
  const cls = `size-3.5 ${tone}`;
  if (status === "error") return <AlertCircle className="size-3.5 text-danger" />;
  if (tool === "web_search") return <Search className={cls} />;
  if (tool === "fetch_url") return <Globe className={cls} />;
  if (tool === "generate_image") return <ImageIcon className={cls} />;
  if (tool === "save_files" || tool === "save_my_text" || tool === "write_my_file") return <FileText className={cls} />;
  if (tool === "create_my_folder" || tool === "my_folders") return <FolderPlus className={cls} />;
  if (tool === "read_my_file" || tool === "my_files") return <FileSearch className={cls} />;
  if (status === "running") return <Loader2 className={`${cls} motion-safe:animate-spin`} />;
  return <Check className={cls} />;
}

function AgentTrace({ steps, pending }: { steps: NonNullable<ChatMessage["steps"]>; pending: boolean }) {
  const work = steps.filter((step) => step.tool !== "plan");
  const [open, setOpen] = useState(true);
  if (!work.length && !pending) return null;
  const rows = work.length ? steps : steps.filter((step) => step.tool === "plan").slice(-1);
  const failed = work.some((step) => step.status === "error");
  const title = pending ? "Работаю" : failed ? "Остановилось" : "Сделано";
  const count = work.length || rows.length;
  return (
    <div className="mb-3 overflow-hidden rounded-2xl border border-line bg-elev">
      <button type="button" className="flex min-h-10 w-full items-center gap-2 px-3 text-left" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className={`size-1.5 rounded-full ${pending ? "animate-pulse bg-accent" : failed ? "bg-danger" : "bg-accent"}`} />
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-faint">{count} {stepWord(count)}</span>
        <ChevronDown className={`ml-auto size-3.5 text-faint transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <ol className="border-t border-line px-3 py-2">
          {rows.map((step, index) => (
            <li key={step.id} className="relative flex gap-3 pb-3 last:pb-0">
              {index < rows.length - 1 ? <span className="absolute top-6 left-[11px] h-[calc(100%-12px)] w-px bg-line" /> : null}
              <span className={`relative z-10 mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border bg-bg ${step.status === "running" ? "border-accent" : step.status === "error" ? "border-danger" : "border-line"}`}>
                <StepMark tool={step.tool} status={step.status} />
              </span>
              <span className="min-w-0 pt-0.5">
                <span className={`block text-sm ${step.status === "running" ? "text-fg" : "text-muted"}`}>{step.label}</span>
                {step.detail ? <span className="mt-0.5 block truncate text-xs text-faint">{step.detail}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function AssistantBubble({
  readonly,
  diagnostics,
  message,
  reactions,
  stickers,
  pending,
  continuing,
  canRegenerate,
  face,
  personaId,
  label,
  assistantName = "",
  onRegenerate,
  onAsk,
  askable,
  askNote,
  onDelete,
  onQuote,
  onContinue,
  onReact,
}: {
  readonly: boolean;
  diagnostics: boolean;
  message: ChatMessage;
  reactions: { reaction: ChatReaction; count: number; selected?: boolean }[];
  stickers: ReturnType<typeof splitStickerContent>["stickers"];
  pending: boolean;
  continuing?: boolean;
  canRegenerate: boolean;
  face?: FaceVariant;
  personaId?: string;
  label: string;
  assistantName?: string;
  onRegenerate: () => void;
  onAsk?: (text: string) => void;
  askable?: boolean;
  askNote?: string;
  onDelete?: () => void;
  onQuote?: (text: string) => void;
  onContinue?: () => void;
  onReact?: (reaction: ChatReaction) => void;
}) {
  const lang = useLang();
  const copyableContent = stripChatCards(message.content).trim();
  const busyNotice = Boolean(message.error && isProviderNotice(message.error) && !diagnostics);
  const tokens = usageLine(message.usage);
  const wasStreaming = useRef(pending);
  if (pending) wasStreaming.current = true;
  const waiting = pending && !message.content.trim() && !message.error && !message.stopped && !message.imageUrl && !stickers.length;
  const showThinking = waiting && !message.web && !message.image && !message.steps?.some((step) => step.tool !== "plan");
  const mood = usePassingMood(
    message.error ? "oops" : waiting && message.image ? "draw" : waiting && message.web ? "seek" : waiting ? "think" : pending ? "talk" : message.content || message.imageUrl ? "happy" : "idle",
  );
  const src = pictureSrc(message.imageUrl);
  const tx = useTx();
  const [pick, setPick] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const gestures = useGestureSurface();
  const box = useRef<HTMLDivElement>(null);
  const crossed = useRef(false);
  const swipe = useSwipe({
    enabled: gestures && !pending,
    onMove(dx) {
      const x = Math.max(0, Math.min(dx, 96));
      if (box.current && !motionReduced()) box.current.style.transform = `translateX(${x}px)`;
      const hit = dx >= 64;
      if (hit !== crossed.current) {
        crossed.current = hit;
        if (hit) haptic("selection");
      }
    },
    commit: (dx, velocity) => dx >= 64 || velocity >= 0.5,
    onCommit() {
      resetSwipe();
      haptic("light");
      if (message.content) onQuote?.(replaceStickerTokens(message.content).replace(/\s+/g, " ").trim().slice(0, 240));
    },
    onCancel: resetSwipe,
  });
  function resetSwipe() {
    crossed.current = false;
    if (!box.current) return;
    box.current.style.transition = "transform .18s";
    box.current.style.transform = "";
    window.setTimeout(() => {
      if (box.current) box.current.style.transition = "";
    }, 200);
  }
  const done = !pending && Boolean(message.content || message.error || message.imageUrl || stickers.length);
  return (
    <div className="group/msg flex sm:gap-3" {...swipe}>
      <div className="hidden sm:block">
        {personaId ? <CatalogArt kind="personas" id={personaId} className="size-11 rounded-full" sizes="44px" /> : <ModelFace name={message.model || message.providerName || "vvvion"} mood={mood} size={44} variant={face} />}
      </div>
      <div className="min-w-0 flex-1 pb-3">
        <MessageActionMenu bodyClassName="w-full" disabled={!done || !(message.content || canRegenerate || onDelete)}
          footer={done && (onReact || reactions.length) ? <MessageReactions reactions={reactions} onToggle={onReact} /> : undefined}
          body={<div ref={box} className="relative min-w-0">
        <div className="mb-1 flex items-center gap-2 text-xs text-faint">
          <span className="sm:hidden">
            {personaId ? <CatalogArt kind="personas" id={personaId} className="size-7 rounded-full" sizes="28px" /> : <ModelFace name={message.model || message.providerName || "vvvion"} mood={mood} size={28} variant={face} />}
          </span>
          <span>{assistantName.trim() || message.providerName || "vvvion.space"}</span>
          {label ? <span className="max-w-[14rem] truncate">{label}</span> : null}
          <span className="tabular-nums">{clock(message.createdAt)}</span>
          <span className="ml-auto flex items-center">
            {tokens ? (
              <button
                type="button"
                className="press inline-flex size-8 items-center justify-center rounded-lg text-faint hover:bg-subtle hover:text-fg"
                aria-label="Токены"
                aria-expanded={usageOpen}
                onClick={() => setUsageOpen((value) => !value)}
              >
                <Info className="size-3.5" />
              </button>
            ) : null}
          </span>
        </div>
        {usageOpen && tokens ? <p className="mb-1 text-xs text-faint tabular-nums">{tokens}</p> : null}
        {showThinking ? <ThinkingStatus /> : null}
        {!showThinking && message.steps?.length ? <AgentTrace steps={message.steps} pending={pending} /> : null}
        {message.reasoning ? <Thought text={message.reasoning} /> : null}
        {continuing ? (
          <p role="status" className="mb-2 text-sm text-muted">
            {tx({
              ru: "Ответ продолжит писаться в фоне. Экран можно выключить.",
              en: "The reply will continue in the background. You can turn off your screen.",
              kk: "Жауап фондық режимде жазыла береді. Экранды өшіруге болады.",
            })}
          </p>
        ) : null}
        {pending && message.image && !src ? <ImagePlate /> : null}
        {src ? <ChatPicture url={src} alt={copyableContent || "Сгенерированная картинка"} /> : null}
        {message.web || message.sources?.length ? <SearchEvidence sources={message.sources} summary={message.search} pending={pending} failed={Boolean(message.error || message.stopped)} /> : null}
        {!pending && message.files?.filter(file => (file.kind === "audio" || isVoiceAudio(file.name, file.mime)) && (file.url || file.dataUrl)).map(file =>
          <div key={file.id} className="my-2"><VoicePlayer src={(file.url || file.dataUrl)!} name={file.name} bytes={file.size} synthetic /></div>
        )}
        {message.content ? (
          <div className={wasStreaming.current ? "vv-stream-answer" : undefined}>
            <Markdown allowCards sources={message.sources} text={message.content} live={pending} askable={askable} askNote={askNote} onAsk={onAsk} />
            {!pending?<LinkPreviews text={copyableContent}/>:null}
          </div>
        ) : null}
        {message.freeQuota && !readonly ? <FreeChatQuotaCard quota={message.freeQuota} onRetry={canRegenerate ? onRegenerate : undefined} /> : message.error ? (
          <div role="status" className="mt-2 flex items-start gap-3 rounded-2xl border border-line bg-subtle px-4 py-3 text-sm leading-relaxed"><Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" /><p className="whitespace-pre-line">{busyNotice ? busyModelNotice[lang] : <FriendlyErrorText error={message.error} />}</p></div>
        ) : null}
        {message.error && canRegenerate && !message.freeQuota ? <button type="button" className="press mt-3 min-h-11 rounded-xl border border-line px-4 text-sm" onClick={onRegenerate}>{{ ru: "Повторить ответ", en: "Try again", kk: "Қайталап көру" }[lang]}</button> : null}
        {!pending && !message.error && !message.stopped && message.truncated ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
            <p role="status">{{ ru: "Ответ обрезан по лимиту длины.", en: "The reply reached the length limit.", kk: "Жауап ұзындық шегіне жетті." }[lang]}</p>
            {onContinue ? <button type="button" className="press min-h-11 rounded-xl border border-line px-4 text-sm" onClick={onContinue}>{{ ru: "Продолжить", en: "Continue", kk: "Жалғастыру" }[lang]}</button> : null}
          </div>
        ) : null}
        {message.stopped ? <p className="mt-2 text-sm text-faint">Остановлено</p> : null}
          {stickers.length ? <div className="mt-2 flex flex-wrap gap-2">{stickers.map((code, i) => <StickerImage key={code + "-" + i} code={code} className="size-36 max-w-full" />)}</div> : null}
          </div>}>
          {(close) => <>
            {copyableContent ? <SpeakButton text={copyableContent} close={close} /> : null}
            {copyableContent ? <MessageAction onClick={() => { close(); setPick(true); }}><TextSelect aria-hidden />{tx({ ru: "Выделить", en: "Select text", kk: "Мәтінді таңдау" })}</MessageAction> : null}
            {copyableContent ? <MessageAction onClick={() => { close(); void copyText(markdownPlainText(replaceStickerTokens(copyableContent))); }}><Copy aria-hidden />{tx({ ru: "Скопировать", en: "Copy", kk: "Көшіру" })}</MessageAction> : null}
            {onQuote && copyableContent ? <MessageAction onClick={() => { close(); onQuote(replaceStickerTokens(copyableContent).replace(/\s+/g, " ").trim().slice(0, 240)); }}><Reply aria-hidden />{tx({ ru: "Ответить", en: "Reply", kk: "Жауап беру" })}</MessageAction> : null}
            {canRegenerate ? <MessageAction onClick={() => { close(); onRegenerate(); }}><RefreshCw aria-hidden />{tx({ ru: "Ответить заново", en: "Regenerate reply", kk: "Жауапты қайта жазу" })}</MessageAction> : null}
            {onDelete ? <MessageAction danger onClick={() => { close(); onDelete(); }}><Trash2 aria-hidden />{tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</MessageAction> : null}
          </>}
        </MessageActionMenu>
        {pick ? <SelectText text={replaceStickerTokens(copyableContent)} onClose={() => setPick(false)} /> : null}
      </div>
    </div>
  );
}

function ImagePlate() {
  return (
    <div className="relative mt-2 flex h-32 w-full max-w-64 flex-col justify-end overflow-hidden rounded-2xl border border-line bg-elev p-3" role="status" aria-label="Генерация изображения">
      <div className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-br from-accent/15 via-transparent to-accent/25" />
      <div className="relative mb-3 flex items-center gap-2 text-xs text-muted"><span className="size-2 animate-pulse rounded-full bg-accent" /> Создаю изображение…</div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full w-1/3 animate-[image-scan_2.8s_ease-in-out_infinite] rounded-full bg-accent" style={{ animationName: "image-scan" }} /></div>
      <style>{`@keyframes image-scan { 0% { transform: translateX(-110%); } 100% { transform: translateX(310%); } }`}</style>
    </div>
  );
}

function ChatPicture({ url, alt }: { url: string; alt: string }) {
  return <ChatImage src={url} name="vvvion-image" alt={alt} className="image-reveal max-h-[28rem] w-full max-w-xl rounded-2xl border border-line object-contain" />;
}

function Thought({ text }: { text: string }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-2">
      <button
        type="button"
        className="press inline-flex h-8 items-center gap-1 rounded-xl px-1 text-xs text-muted"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown className={open ? "size-3.5 transition-transform" : "size-3.5 -rotate-90 transition-transform"} />
        {tx({ ru: "Ход мысли", en: "Reasoning", kk: "Ой барысы" })}
      </button>
      {open && text ? (
        <div className="mt-1 max-h-48 overflow-y-auto rounded-2xl border border-line bg-subtle px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-muted">
          {text}
        </div>
      ) : null}
    </div>
  );
}

function speakable(raw: string) {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/!\[[^\]]*]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_~>#|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2500);
}

function speechHash(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

let speechNow = "";
let speechAudio: HTMLAudioElement | null = null;
let speechGen = 0;
const speechUrls = new Map<string, string>();
const speechWatch = new Set<() => void>();
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function speechEmit() {
  for (const fn of speechWatch) fn();
}

function unlockSpeech() {
  const audio = new Audio();
  audio.setAttribute("playsinline", "true");
  audio.preload = "auto";
  audio.src = SILENT_WAV;
  void audio.play().then(() => {
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch {
      /* some browsers reject a seek on a silent wav */
    }
  }).catch(() => undefined);
  return audio;
}

async function rememberSpeech(clean: string, res: Response) {
  const blob = await res.blob();
  if (blob.size < 32) throw new Error("Голос не ответил");
  const type = blob.type || "audio/mpeg";
  if (type.includes("json") || type.startsWith("text/")) {
    const message = await blob.text();
    throw new Error(message.slice(0, 180) || "Голос не ответил");
  }
  try {
    if ("caches" in window) {
      const key = new Request(new URL(`/__vvvion_tts__/${speechHash(clean)}`, window.location.origin));
      const cache = await caches.open("vvvion-tts");
      await cache.put(key, new Response(blob.slice(0), { headers: { "content-type": type } }));
    }
  } catch {
    /* playback does not depend on the cache */
  }
  return URL.createObjectURL(blob);
}

async function playSpeech(text: string, armed?: HTMLAudioElement) {
  const clean = speakable(text);
  if (clean.length < 2) return;
  if (speechNow === clean) {
    speechGen += 1;
    speechAudio?.pause();
    speechNow = "";
    speechEmit();
    return;
  }
  const mine = ++speechGen;
  speechAudio?.pause();
  const audio = armed ?? unlockSpeech();
  speechAudio = audio;
  speechNow = clean;
  speechEmit();
  try {
    let url = speechUrls.get(clean);
    if (!url) {
      let hit: Response | undefined;
      try {
        if ("caches" in window) {
          const key = new Request(new URL(`/__vvvion_tts__/${speechHash(clean)}`, window.location.origin));
          hit = await (await caches.open("vvvion-tts")).match(key);
        }
      } catch {
        hit = undefined;
      }
      if (hit) {
        const blob = await hit.blob();
        if (blob.size >= 32) url = URL.createObjectURL(blob);
      }
      if (!url) {
        const res = await fetch("/api/tts", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: clean }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(body.message || "Голос не ответил");
        }
        url = await rememberSpeech(clean, res);
      }
      speechUrls.set(clean, url);
      if (speechUrls.size > 8) {
        const first = speechUrls.keys().next().value;
        if (first && first !== clean) {
          const old = speechUrls.get(first);
          if (old) URL.revokeObjectURL(old);
          speechUrls.delete(first);
        }
      }
    }
    if (mine !== speechGen) return;
    audio.src = url;
    audio.onended = () => {
      if (speechAudio === audio) {
        speechNow = "";
        speechEmit();
      }
    };
    await audio.play();
    speechEmit();
  } catch (err) {
    if (mine !== speechGen) return;
    speechNow = "";
    speechEmit();
    const message = err instanceof Error ? err.message : "Голос не ответил";
    toast.error(/notallowed|user gesture|interact/i.test(message) ? "Браузер заблокировал звук. Нажмите ещё раз." : message);
  }
}

function SpeakButton({ text, close }: { text: string; close: () => void }) {
  const tx = useTx();
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((value) => value + 1);
    speechWatch.add(fn);
    return () => {
      speechWatch.delete(fn);
    };
  }, []);
  const clean = speakable(text);
  if (clean.length < 2) return null;
  const on = speechNow === clean;
  return (
    <MessageAction onClick={() => { close(); void playSpeech(text, on ? undefined : unlockSpeech()); }}>
      {on ? <Square aria-hidden className="fill-current" /> : <Volume2 aria-hidden />}
      {on ? tx({ ru: "Остановить", en: "Stop speaking", kk: "Тоқтату" }) : tx({ ru: "Озвучить", en: "Read aloud", kk: "Дауыстап оқу" })}
    </MessageAction>
  );
}
