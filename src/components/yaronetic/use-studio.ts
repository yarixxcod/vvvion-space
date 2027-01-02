import { setWornLook, wornLook } from "@/components/yaronetic/worn-look";
import { saveAiSettings } from "@/lib/ai/ai-settings";
import { useAiSettingsSync } from "@/components/yaronetic/use-ai-settings-sync";
import { readVoiceReplies } from "@/lib/ai/voice-reply";
import type { RetryableChatFailure } from "@/lib/ai/chat-response-failure";
import { applyTheme } from "@/lib/appearance";
import { useAssistantName } from "@/components/yaronetic/use-assistant-name";
import { cleanAssistantName } from "@/lib/ai/assistant-name";
import { txNow } from "@/lib/lang";
import { effectiveReasoning, parseReasoningChoice, reasoningCapability, type ReasoningChoice, type ReasoningCapability } from "@/lib/ai/reasoning";
import { getPremium } from "@/lib/social/premium";
import { VOICE_PROMPT } from "@/lib/ai/voice-turn";
import {stickerMeaning} from "@/lib/stickers";
import { chatReactions, isChatReaction, peelModelReaction, peelQuestionLike, type ChatReaction } from "@/lib/ai/question-like";
import { boundDraft, clearDraftIfUnchanged, clearOwnerDrafts, focusDraft, readDraft, resumeDraftContext, writeDraft } from "@/lib/ai/drafts";
import { editUserTurn, finishUnstartedReply, settleWithin, waitForChatPreparation } from "@/lib/ai/chat-preparation";
import { factsFromUserText, forgetNeedle, isAboutUser, memoryActive, memoryForChat, moveNewChatMemory, readMemory, upsertMemoryFacts, writeMemory } from "@/lib/ai/memory";
import { flushOwner, noteConfirmed } from "@/lib/ai/memory-remote";
import { readAgentPrefs } from "@/lib/ai/agent-prefs";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BUILTIN_ID,
  DEFAULT_NAME,
  PREF_CHAT,
  PREF_CHAT_OWNER,
  PREF_FACE,
  PREF_SEARCH,
  PREF_REASON,
  PREF_SCENARIO,
  PREF_NAME,
  PREF_PROVIDER,
  PREF_THEME,
  blankProvider,
  builtinProvider,
  makeTitle,
  showChatTitle,
} from "@/lib/ai/defaults";
import { deleteChat, loadChats, loadProviders, saveChat, saveProviders, clearChats, wipeDatabase } from "@/lib/ai/db";
import { GUEST_OWNER, localChatAccess } from "@/lib/ai/chat-owner";
import { initialChat } from "@/lib/ai/chat-startup";
import { cloudChatsStamp, deleteCloudChat, deleteAllCloudChats, goneCloudChats, listCloudChats, restoreCloudChat } from "@/lib/ai/cloud";
import { joinRemote, renewed, withGone } from "@/lib/ai/chat-merge";
import { saveCloudChatNotice } from "@/lib/ai/cloud-notice";
import { ACCOUNT_REQUIRED_MESSAGE, PICTURE_ACCOUNT_MESSAGE } from "@/lib/ai/guest-limit";
import { ChatProviderFailure, FreeChatQuotaError, streamChat } from "@/lib/ai/stream-client";
import { markResearchFollowup } from "@/lib/ai/research-followup";
import { pluginNote } from "@/lib/ai/calc";
import type { Chat, ChatFile, ChatMessage, ChatTurn, Provider, ThemeMode, Usage } from "@/lib/ai/types";
import { isFaceVariant, type FaceVariant } from "@/components/yaronetic/model-face";
import { isSearchEngine, type SearchEngine } from "@/lib/ai/search-engine";
import { applyPaper, readStoredPaper, PREF_PAPER, type PaperId } from "@/lib/ai/paper";
import { readLivePersona } from "@/lib/social/persona-live";
import { listImageModels, listModels } from "@/lib/social/admin";
import { getBearerToken } from "@/lib/auth/client";
import { appNotify, messagePreviewOn, nativeShell, pageAway } from "@/lib/app-bridge";
import { plainText } from "@/lib/social/push-policy";
import { playSound } from "@/lib/sounds";
import { announceTasks, stopAgentTask } from "./use-agent-task";
import type { TaskView } from "@/lib/ai/tasks/types";
import { haptic } from "@/lib/haptic";
import { playable } from "@/lib/music/list-core";
import { openAlbum, setMode } from "@/lib/player/store";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

const USUAL_PROMPT = builtinProvider().systemPrompt;
const LEGACY_NAME = "Yaronetic";

function seedBuiltin(rows?: { name: string; displayName: string; icon?: string; premiumOnly?: boolean; popular?: boolean; reasoning?: ReasoningCapability }[]): Provider {
  const base = builtinProvider();
  if (!rows?.length) return base;
  const models = rows.map((row) => row.name);
  return {
    ...base,
    models,
    model: models.includes(base.model) ? base.model : models[0] || base.model,
  };
}

const LEGACY_PROMPT =
  "Ты Yaronetic — точный и спокойный ассистент. Отвечай на языке пользователя, по существу. Код и таблицы оформляй в Markdown. Не выдумывай факты и источники.";
const PREVIOUS_PROMPT =
  "Ты vvvion.space — точный и спокойный ассистент. Отвечай на языке пользователя, по существу. Код и таблицы оформляй в Markdown. Не выдумывай факты и источники.";
const SHORT_PROMPT =
  "Ты vvvion.space — точный и спокойный ассистент. Отвечай на языке пользователя. Длина соразмерна вопросу: коротко, если вопрос короткий; развёрнуто — только когда просят объяснить, сравнить, написать код, таблицу или план. Без вступлений, повторов и лишних списков. Код и таблицы оформляй в Markdown. Не выдумывай факты и источники.";
const LENGTH_PROMPT =
  "Ты vvvion.space — точный и спокойный ассистент. Отвечай на языке пользователя. Длина соразмерна вопросу: коротко, если вопрос короткий; развёрнуто — только когда просят объяснить, сравнить, написать код, таблицу или план. Без вступлений, повторов и лишних списков. Код и таблицы оформляй в Markdown. Формулы пиши в TeX: короткие в $...$, отдельные строкой в $$...$$. Рецепты и инструкции пиши списком Markdown, без тегов Sequence и Step. Не выдумывай факты и источники.";

function readTheme(): ThemeMode {
  try {
    return localStorage.getItem(PREF_THEME) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function readPaper(): PaperId {
  try {
    const value = localStorage.getItem(PREF_PAPER);
    const paper = readStoredPaper(value);
    if (value && value !== paper) localStorage.setItem(PREF_PAPER, paper);
    return paper;
  } catch {
    return "plain";
  }
}

function readFace(): FaceVariant {
  try {
    const value = localStorage.getItem(PREF_FACE);
    return isFaceVariant(value) ? value : "pebble";
  } catch {
    return "pebble";
  }
}

function readSearch(): SearchEngine {
  try {
    const value = localStorage.getItem(PREF_SEARCH);
    return isSearchEngine(value) ? value : "duck";
  } catch {
    return "duck";
  }
}

function readReasoning(): ReasoningChoice {
  try {
    const value = localStorage.getItem(PREF_REASON);
    return value === "0" ? "off" : parseReasoningChoice(value) ?? "auto";
  } catch {
    return "auto";
  }
}

function noteLimit(pct: number) {
  if (pct <= 0) return; // A limit card requires a server-confirmed reset, not this estimate.
  const band = pct <= 10 ? 10 : pct <= 25 ? 25 : pct <= 50 ? 50 : null;
  if (band == null) return;
  const key = `vvvion.limit.${new Date().toISOString().slice(0, 10)}`;
  let seen = 100;
  try {
    const stored = Number(sessionStorage.getItem(key) ?? 100);
    seen = Number.isFinite(stored) ? stored : 100;
  } catch {
    seen = 100;
  }
  if (band >= seen) return;
  try {
    sessionStorage.setItem(key, String(band));
  } catch {
    /* private mode */
  }
  const text =
    band === 10
        ? "Осталось меньше 10% дневного лимита."
        : band === 25
          ? "Осталось 25% дневного лимита."
          : "Осталась половина дневного лимита.";
  toast(text, { duration: 7000 });
}

function readOwner(): string | null {
  try {
    return localStorage.getItem(PREF_CHAT_OWNER);
  } catch {
    return null;
  }
}

function writeOwner(owner: string | null) {
  try {
    if (owner) localStorage.setItem(PREF_CHAT_OWNER, owner);
    else localStorage.removeItem(PREF_CHAT_OWNER);
  } catch {
    /* private mode */
  }
}

function wireTurns(items: ChatMessage[]): ChatTurn[] {
  const lastUser = [...items].reverse().find((item) => item.role === "user")?.id;
  const turns: ChatTurn[] = [];
  for (const item of items) {
    const notes = (item.files ?? []).flatMap((file) => {
      if (file.kind === "text" && file.text) return [`Файл «${file.name}»:\n${file.text}`];
      if (file.kind === "file") return [`Приложен файл «${file.name}».`];
      return [];
    });
    const spoken = item.role === "user" ? stickerMeaning(item.content.trim()) : peelQuestionLike(item.content.trim()).text;
    const text = [spoken, ...notes].filter(Boolean).join("\n\n").slice(0, 24_000);
    const images =
      item.id === lastUser ? (item.files ?? []).filter((file) => file.kind === "image" && file.dataUrl) : [];
    if (!text && images.length === 0) continue;
    const turn: ChatTurn = !images.length
      ? { role: item.role, content: text }
      : {
          role: item.role,
          content: [
            ...(text ? [{ type: "text" as const, text }] : []),
            ...images.flatMap((image) =>
              image.dataUrl ? [{ type: "image_url" as const, image_url: { url: image.dataUrl } }] : [],
            ),
          ],
        };
    turns.push(turn);
  }
  return turns;
}

/** As long as the server itself writes one answer. */
const ANSWER_WAIT = 15 * 60_000;
type LiveRun = {
  controller: AbortController;
  requestStarted: boolean;
  chatId: string;
  asstId: string;
  base: Chat;
  messages: ChatMessage[];
};

type DetachedWatch = {
  chatId: string;
  asstId: string;
  until: number;
  startedAt: number;
  userMessageId?: string;
};

function isNetworkDrop(err: unknown): boolean {
  if (err instanceof DOMException && err.name === "AbortError") return false;
  if (!(err instanceof Error)) return false;
  const text = err.message.toLowerCase();
  return (
    err instanceof TypeError ||
    text.includes("network error") ||
    text.includes("failed to fetch") ||
    text.includes("load failed") ||
    text.includes("networkerror") || text.includes("соединение прервано до завершения")
  );
}

function isDropError(value: string | undefined): boolean {
  if (!value) return false;
  const text = value.toLowerCase();
  return text.includes("network error") || text.includes("failed to fetch") || text.includes("load failed") || text.includes("networkerror") || text.includes("соединение прервано до завершения");
}

function lastAssistant(chat: Chat): ChatMessage | undefined {
  for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
    if (chat.messages[i]?.role === "assistant") return chat.messages[i];
  }
  return undefined;
}

function replyRichness(chat: Chat | undefined): number {
  const msg = chat ? lastAssistant(chat) : undefined;
  if (!msg) return 0;
  return msg.content.length + (msg.imageUrl ? 1_000_000 : 0);
}

async function postStop(chatId: string) {
  const headers = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  await fetch("/api/chat", {
    method: "POST",
    headers,
    credentials: "same-origin",
    body: JSON.stringify({ mode: "stop", chatId }),
  });
}

export function useStudio(
  initialModels?: { name: string; displayName: string; icon?: string; premiumOnly?: boolean; popular?: boolean; reasoning?: ReasoningCapability }[],
  requestedChatId?: string,
) {
  const { user, isPending } = useCurrentUserState();
  const premiumUserId = user?.id;
  const [premiumModels, setPremiumModels] = useState<string[]>(() => (initialModels ?? []).filter(m=>m.premiumOnly).map(m=>m.name));
  const [popularModels, setPopularModels] = useState<string[]>(() =>
    (initialModels ?? []).filter((row) => row.popular).map((row) => row.name),
  );
  const [premiumActive, setPremiumActive] = useState(false);
  useEffect(() => {
    let dead = false;
    setPremiumActive(false);
    if (!premiumUserId) return;
    const refresh = () => { if (document.hidden) return; void getPremium().then(value => { if(!dead) setPremiumActive(value.active); }).catch(() => { if(!dead) setPremiumActive(false); }); };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("vv-premium-refresh", refresh);
    return () => {
      dead = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("vv-premium-refresh", refresh);
    };
  }, [premiumUserId]);
  const [ready, setReady] = useState(false);
  const [loadedHistoryOwner, setLoadedHistoryOwner] = useState<string | null>(null);
  const [theme, setThemeState] = useState<ThemeMode>("dark");
  const [paper, setPaperState] = useState<PaperId>("plain");
  const [face, setFaceState] = useState<FaceVariant>("pebble");
  const [searchEngine, setSearchEngineState] = useState<SearchEngine>("duck");
  const [reasoningChoice, setReasoningState] = useState<ReasoningChoice>("auto");
  const nameAccount = !isPending && user && !user.isDevFallback ? user.id : null;
  const assistantName = useAssistantName(nameAccount);
  const displayName = assistantName.value ?? DEFAULT_NAME;
  const [providers, setProviders] = useState<Provider[]>(() => [seedBuiltin(initialModels)]);
  const [activeProviderId, setActiveProviderIdState] = useState(BUILTIN_ID);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatIdState] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatFailure, setChatFailure] = useState<{ chatId: string; ownerEpoch: number; wipeEpoch: number; userMessageId: string; kind: RetryableChatFailure } | null>(null);
  const [, refreshRuns] = useState(0);
  const liveRuns = useRef(new Map<string, LiveRun>());
  const watches = useRef(new Map<string, DetachedWatch>());
  const preparing = useRef(false);
  const markRuns = useCallback(() => {
    busyRef.current = preparing.current || liveRuns.current.size > 0 || watches.current.size > 0;
    refreshRuns(revision => revision + 1);
  }, []);
  const runningHere = activeChatId && (liveRuns.current.has(activeChatId) || watches.current.has(activeChatId));
  const streamingChatId = runningHere ? activeChatId : null;
  const streaming = Boolean(runningHere);
  const continuingId = activeChatId && watches.current.has(activeChatId) ? activeChatId : null;
  const [draftSnapshot, setDraftSnapshot] = useState<{ owner: string | null; chat: string | null; text: string }>();
  const draftRef = useRef(draftSnapshot);
  const draftOwner = isPending ? undefined : user?.id ?? null;
  const draftMatches = draftSnapshot && draftSnapshot.owner === draftOwner && draftSnapshot.chat === activeChatId;
  const draft = draftMatches ? draftSnapshot.text : "";
  const draftReady = Boolean(draftMatches && loadedHistoryOwner === (draftOwner ?? GUEST_OWNER));
  const guestLeftRef = useRef<number | null>(null);
  const picturesLeftRef = useRef<number | null>(null);
  const [guestLeft, setGuestLeft] = useState<number | null>(null);
  const [picturesLeft, setPicturesLeft] = useState<number | null>(null);
  const showGuest = useCallback((data: { limited?: boolean; remaining?: number | null; pictures?: number }) => {
    if (!data.limited || typeof data.remaining !== "number") return;
    guestLeftRef.current = data.remaining;
    setGuestLeft(data.remaining);
    picturesLeftRef.current = data.pictures ?? 0;
    setPicturesLeft(data.pictures ?? 0);
  }, []);
  const [needAccount, setNeedAccount] = useState(false);
  const dismissAccountGate = useCallback(() => setNeedAccount(false), []);
  const [imageMode, setImageMode] = useState(false);
  const [webMode, setWebMode] = useState(false);
  const [scenarioMode,setScenarioMode]=useState(false);
  const scenarioRef=useRef(false);
  const [jobMode, setJobMode] = useState(false);
  const [askMode, setAskMode] = useState(true);
  const [attachments, setAttachments] = useState<ChatFile[]>([]);
  const [modelLabels, setModelLabels] = useState<Record<string, string>>(() =>
    Object.fromEntries((initialModels ?? []).map((row) => [row.name, row.displayName || row.name])),
  );
  const [modelReasoning, setModelReasoning] = useState<Record<string, ReasoningCapability>>(() =>
    Object.fromEntries((initialModels ?? []).flatMap((row) => row.reasoning ? [[row.name, row.reasoning]] : [])),
  );
  const modelReasoningRef = useRef(modelReasoning);
  modelReasoningRef.current = modelReasoning;
  const [modelIcons, setModelIcons] = useState<Record<string, string>>(() =>
    Object.fromEntries((initialModels ?? []).map((row) => [row.name, row.icon || ""])),
  );
  const [modelPrompts, setModelPrompts] = useState<Record<string, string>>({});
  const [imageModels, setImageModels] = useState<{ name: string; displayName: string }[]>([]);

  const messagesRef = useRef<ChatMessage[]>([]);
  const chatsRef = useRef<Chat[]>([]);
  const providersRef = useRef<Provider[]>(providers);
  const activeChatRef = useRef<string | null>(null);
  const manualChatChoice = useRef(false);
  const chatLinkRef = useRef({ id: requestedChatId, handled: false });
  if (chatLinkRef.current.id !== requestedChatId) {
    chatLinkRef.current = { id: requestedChatId, handled: false };
  }
  const stopRef = useRef(false);
  const abandonRef = useRef(false);
  const pullRef = useRef<() => void>(() => undefined);
  const persistRef = useRef<(chat: Chat, cloudNow?: boolean) => Promise<void>>(async () => undefined);
  const imageModelsRef = useRef<{ name: string; displayName: string }[]>([]);
  const modelLabelsRef = useRef<Record<string, string>>({});
  const modelPromptsRef = useRef<Record<string, string>>({});
  const searchEngineRef = useRef<SearchEngine>("duck");
  const reasoningRef = useRef<ReasoningChoice>("auto");
  const displayNameRef = useRef(DEFAULT_NAME);
  const wipeEpoch = useRef(0);
  const ownerEpoch = useRef(0);
  const persistenceTail = useRef(new Map<string, Promise<void>>());
  displayNameRef.current = displayName;
  const busyRef = useRef(false);
  const readyRef = useRef(true);
  const userIdRef = useRef<string | null>(null);
  const draftWarning = useRef(false);
  const publishDraft = useCallback((owner: string | null, chat: string | null, text: string) => {
    const snapshot = { owner, chat, text };
    draftRef.current = snapshot;
    setDraftSnapshot(snapshot);
  }, []);
  const setDraft = useCallback((value: string) => {
    if (draftOwner === undefined || !draftReady) return;
    const chat = activeChatRef.current;
    const text = boundDraft(value);
    if (text) manualChatChoice.current = true;
    publishDraft(draftOwner, chat, text);
    const saved = writeDraft(draftOwner, chat, text);
    if (!saved && !draftWarning.current) {
      toast.error(txNow({
        ru: "Не удалось сохранить черновик. Он останется только в открытом окне.",
        en: "Couldn't save the draft. It will stay in this open window only.",
        kk: "Нобайды сақтау мүмкін болмады. Ол осы ашық терезеде ғана қалады.",
      }));
    }
    draftWarning.current = !saved;
  }, [draftOwner, draftReady, publishDraft]);
  useEffect(() => {
    if (draftOwner === undefined) return;
    const current = draftRef.current;
    if (current && current.owner === draftOwner && current.chat === activeChatId) return;
    publishDraft(draftOwner, activeChatId, readDraft(draftOwner, activeChatId));
  }, [draftOwner, activeChatId, publishDraft]);
  const attachmentsRef = useRef<ChatFile[]>([]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  const setMsgs = useCallback((next: ChatMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  useEffect(() => {
    scenarioRef.current=localStorage.getItem(PREF_SCENARIO)==="1";
    setScenarioMode(scenarioRef.current);
    setAskMode(localStorage.getItem("vvvion.plugin.ask") == null ? true : localStorage.getItem("vvvion.plugin.ask") === "1");
  }, []);

  useEffect(() => {
    const next = user?.id ?? null;
    if (userIdRef.current === next) return;
    ownerEpoch.current += 1;
    userIdRef.current = next;
    manualChatChoice.current = false;
    chatLinkRef.current.handled = false;
    for (const run of liveRuns.current.values()) run.controller.abort();
    liveRuns.current.clear();
    watches.current.clear();
    markRuns();
  }, [user?.id, markRuns]);

  useEffect(() => {
    guestLeftRef.current = guestLeft;
  }, [guestLeft]);

  useEffect(() => {
    providersRef.current = providers;
  }, [providers]);

  useEffect(() => {
    chatsRef.current = chats;
  }, [chats]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const storedProviders = await loadProviders();
        if (cancelled) return;
        const builtin = storedProviders.find((item) => item.kind === "builtin") ?? builtinProvider();
        const fresh = builtinProvider();
        const nextProviders = [
          {
            ...fresh,
            ...builtin,
            kind: "builtin" as const,
            apiKey: "",
            extraHeaders: [],
            baseUrl: fresh.baseUrl,
            chatPath: fresh.chatPath,
            name: !builtin.name || builtin.name === LEGACY_NAME ? fresh.name : builtin.name,
            systemPrompt:
              !builtin.systemPrompt ||
              builtin.systemPrompt === LEGACY_PROMPT ||
              builtin.systemPrompt === PREVIOUS_PROMPT ||
              builtin.systemPrompt === SHORT_PROMPT ||
              builtin.systemPrompt === LENGTH_PROMPT
                ? fresh.systemPrompt
                : builtin.systemPrompt,
            maxTokens:
              !builtin.maxTokens || builtin.maxTokens === 1200 || builtin.maxTokens === 2048 || builtin.maxTokens === 8192
                ? fresh.maxTokens
                : builtin.maxTokens,
          },
        ];
        const themeNext = readTheme();
        const paperNext = readPaper();
        const faceNext = readFace();
        const searchNext = readSearch();
        applyTheme(themeNext);
        applyPaper(paperNext);
        setThemeState(themeNext);
        setPaperState(paperNext);
        setFaceState(faceNext);
        setSearchEngineState(searchNext);
        searchEngineRef.current = searchNext;
        const reasonNext = readReasoning();
        setReasoningState(reasonNext);
        reasoningRef.current = reasonNext;
        setProviders(nextProviders);
        setActiveProviderIdState(BUILTIN_ID);
        readyRef.current = true;
        setReady(true);
      } catch {
        readyRef.current = true;
        setReady(true);
        toast.error("Не удалось открыть локальную историю");
      }
    })();
    return () => {
      cancelled = true;
      abandonRef.current = true;
      for (const run of liveRuns.current.values()) run.controller.abort();
    };
  }, [setMsgs]);

  useEffect(() => {
    if (!ready) return;
    void saveProviders(providers);
    try {
      localStorage.setItem(PREF_PROVIDER, activeProviderId);
      localStorage.setItem(PREF_THEME, theme);
      localStorage.setItem(PREF_PAPER, paper);
      localStorage.setItem(PREF_FACE, face);
      localStorage.setItem(PREF_SEARCH, searchEngine);
    } catch {
      /* private mode */
    }
  }, [ready, providers, activeProviderId, theme, paper, face, searchEngine]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const apply = (rows: { name: string; displayName: string; prompt?: string; icon?: string; premiumOnly?: boolean; popular?: boolean; reasoning?: ReasoningCapability }[]) => {
      if (cancelled || rows.length === 0) return;
      const models = rows.map((row) => row.name);
      setPopularModels(rows.filter((row) => row.popular).map((row) => row.name));
      setPremiumModels(rows.filter(row=>row.premiumOnly).map(row=>row.name));
      setModelReasoning(Object.fromEntries(rows.flatMap((row) => row.reasoning ? [[row.name, row.reasoning]] : [])));
      setModelLabels(Object.fromEntries(rows.map((row) => [row.name, row.displayName || row.name])));
      setModelIcons(Object.fromEntries(rows.map((row) => [row.name, row.icon || ""])));
      setModelPrompts(Object.fromEntries(rows.map((row) => [row.name, (row.prompt || "").trim()])));
      setProviders((current) => {
        const builtin = current.find((item) => item.kind === "builtin");
        if (!builtin) return current;
        const same =
          builtin.models.length === models.length && builtin.models.every((name, index) => name === models[index]);
        const model = models.includes(builtin.model) ? builtin.model : models[0] || "";
        if (same && model === builtin.model) return current;
        return current.map((item) => (item.kind === "builtin" ? { ...item, models, model } : item));
      });
    };
    const pull = () => {
      void listModels()
        .then(apply)
        .catch(() => undefined);
    };
    const pullImages = () => {
      void listImageModels()
        .then((rows) => {
          if (!cancelled) setImageModels(rows);
        })
        .catch(() => undefined);
    };
    pull();
    pullImages();
    const timer = window.setInterval(() => {
      pull();
      pullImages();
    }, 20_000);
    window.addEventListener("focus", pull);
    window.addEventListener("vvvion-models", pull);
    window.addEventListener("vvvion-image-models", pullImages);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", pull);
      window.removeEventListener("vvvion-models", pull);
      window.removeEventListener("vvvion-image-models", pullImages);
    };
  }, [ready]);

  useEffect(() => {
    imageModelsRef.current = imageModels;
  }, [imageModels]);

  useEffect(() => {
    modelLabelsRef.current = modelLabels;
  }, [modelLabels]);

  useEffect(() => {
    modelPromptsRef.current = modelPrompts;
  }, [modelPrompts]);

  const activeProvider =
    providers.find((item) => item.id === activeProviderId) ?? providers[0] ?? builtinProvider();

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyTheme(next);
  }, []);

  const setPaper = useCallback((next: PaperId) => {
    setPaperState(next);
    applyPaper(next);
  }, []);

  const setFace = useCallback((next: FaceVariant) => {
    setFaceState(next);
    // A face takes the place of the worn look, even when it is the face that was there under it.
    if (wornLook()) { setWornLook(null); void saveAiSettings({ data: { face: next } }).catch(() => undefined); }
  }, []);

  const setSearchEngine = useCallback((next: SearchEngine) => {
    searchEngineRef.current = next;
    setSearchEngineState(next);
  }, []);

  const setReasoning = useCallback((next: ReasoningChoice) => {
    reasoningRef.current = next;
    setReasoningState(next);
    try {
      localStorage.setItem(PREF_REASON, next);
    } catch {
      /* private mode */
    }
  }, []);

  const setActiveProviderId = useCallback((id: string) => {
    setActiveProviderIdState(id);
  }, []);

  const updateProvider = useCallback((id: string, patch: Partial<Provider>) => {
    setProviders((current) =>
      current.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, ...patch };
        if (item.kind === "builtin") {
          next.kind = "builtin";
          next.apiKey = "";
          next.baseUrl = builtinProvider().baseUrl;
        }
        return next;
      }),
    );
  }, []);

  useAiSettingsSync(user?.id ?? null, ready, face, providers.find((item) => item.kind === "builtin")?.systemPrompt ?? USUAL_PROMPT, USUAL_PROMPT, (next) => {
    if (next.face) setFaceState(next.face);
    if (next.prompt !== undefined) updateProvider(BUILTIN_ID, { systemPrompt: next.prompt });
  });

  const addProvider = useCallback(() => {
    const next = blankProvider();
    setProviders((current) => [...current, next]);
    setActiveProviderIdState(next.id);
    return next.id;
  }, []);

  const removeProvider = useCallback((id: string) => {
    setProviders((current) => {
      const next = current.filter((item) => item.id !== id || item.kind === "builtin");
      return next.length ? next : [builtinProvider()];
    });
    setActiveProviderIdState((current) => (current === id ? BUILTIN_ID : current));
  }, []);

  const selectChat = useCallback(
    (id: string) => {
      const chat = chatsRef.current.find((item) => item.id === id);
      if (!chat) return;
      manualChatChoice.current = true;
      chatLinkRef.current.handled = true;
      const live = liveRuns.current.get(activeChatRef.current ?? "");
      if (live && live.chatId !== id) {
        const current = chatsRef.current.find((item) => item.id === live.chatId);
        if (current && !current.unread) {
          void persistRef.current({ ...current, unread: true, messages: live.messages, updatedAt: Date.now() }, true);
        }
      }
      activeChatRef.current = id;
      setActiveChatIdState(id);
      const messages = live && live.chatId === id ? live.messages : chat.messages;
      messagesRef.current = messages;
      setMessages(messages);
      if (chat.unread) {
        void persistRef.current({ ...chat, unread: false, messages, updatedAt: Date.now() }, true);
      }
      if (draftOwner !== undefined) focusDraft(draftOwner, id);
    },
    [draftOwner],
  );

  const newChat = useCallback(() => {
    manualChatChoice.current = true;
    chatLinkRef.current.handled = true;
    const live = liveRuns.current.get(activeChatRef.current ?? "");
    if (live) {
      const current = chatsRef.current.find((item) => item.id === live.chatId);
      if (current) {
        void persistRef.current({ ...current, unread: true, messages: live.messages, updatedAt: Date.now() }, true);
      }
    }
    activeChatRef.current = null;
    setActiveChatIdState(null);
    try { localStorage.removeItem(PREF_CHAT); } catch { /* optional */ }
    setMsgs([]);
    if (draftOwner !== undefined) focusDraft(draftOwner, null);
    setAttachments([]);
  }, [draftOwner, setMsgs]);

  const renameChat = useCallback(async (id: string, title: string) => {
    const clean = title.trim().slice(0, 80);
    if (!clean) return;
    const chat = chatsRef.current.find((item) => item.id === id);
    if (!chat) return;
    const next = { ...chat, title: clean, updatedAt: chat.updatedAt + 1 };
    setChats((current) => current.map((item) => (item.id === id ? next : item)));
    const access = localChatAccess(readOwner(), userIdRef.current);
    if (access === "drop") return;
    writeOwner(userIdRef.current ?? GUEST_OWNER);
    await saveChat(next);
    if (userIdRef.current) void saveCloudChatNotice(next).catch(() => undefined);
  }, []);

  /** Conversations deleted in this tab: no answer that is still on its way may bring them back. */
  const goneRef = useRef(new Set<string>());
  const forget = useCallback((ids: Iterable<string>) => {
    const drop = new Set<string>();
    for (const id of ids) { if (!liveRuns.current.has(id) && chatsRef.current.some((item) => item.id === id)) drop.add(id); }
    if (!drop.size) return;
    for (const id of drop) { watches.current.delete(id); void deleteChat(id).catch(() => undefined); }
    markRuns();
    chatsRef.current = chatsRef.current.filter((item) => !drop.has(item.id));
    setChats(chatsRef.current);
    if (activeChatRef.current && drop.has(activeChatRef.current)) {
      activeChatRef.current = null;
      setActiveChatIdState(null);
      try { localStorage.removeItem(PREF_CHAT); } catch { /* optional */ }
      setMsgs([]);
    }
  }, [setMsgs]);

  const removeChat = useCallback(
    async (id: string) => {
      const chat = chatsRef.current.find((item) => item.id === id);
      if (!chat) return;
      const run = liveRuns.current.get(id);
      if (run || watches.current.has(id)) {
        liveRuns.current.delete(id);
        watches.current.delete(id);
        run?.controller.abort();
        if (userIdRef.current) void postStop(id).catch(() => undefined);
        markRuns();
      }
      const wasActive = activeChatRef.current === id;
      chatsRef.current = chatsRef.current.filter((item) => item.id !== id);
      setChats(chatsRef.current);
      if (wasActive) {
        activeChatRef.current = null;
        setActiveChatIdState(null);
        try { localStorage.removeItem(PREF_CHAT); } catch { /* optional */ }
        setMsgs([]);
      }
      const owner = userIdRef.current;
      goneRef.current.add(id);
      // At once and everywhere: a closed tab must not leave the conversation on the other devices.
      void deleteChat(id).catch(() => undefined);
      const removing = owner ? deleteCloudChat({ data: id }).catch(() => undefined) : Promise.resolve(undefined);
      let undone = false;
      toast(txNow({ ru: "Чат удалён", en: "Chat deleted", kk: "Чат жойылды" }), {
        duration: 5000,
        onDismiss: () => { if (!undone) writeDraft(owner, id, ""); },
        onAutoClose: () => { if (!undone) writeDraft(owner, id, ""); },
        action: {
          label: txNow({ ru: "Отменить", en: "Undo", kk: "Қайтару" }),
          onClick: () => {
            if (undone || userIdRef.current !== owner) return;
            undone = true;
            goneRef.current.delete(id);
            chatsRef.current = [chat, ...chatsRef.current.filter((item) => item.id !== chat.id)].sort((a, b) => b.updatedAt - a.updatedAt);
            setChats(chatsRef.current);
            void saveChat(chat).catch(() => undefined);
            if (owner) void removing.then(() => restoreCloudChat({ data: chat })).catch(() => undefined);
            if (wasActive && !activeChatRef.current) {
              activeChatRef.current = chat.id;
              setActiveChatIdState(chat.id);
              setMsgs(chat.messages);
            }
          },
        },
      });
    },
    [setMsgs],
  );

  const removeAllChats = useCallback(async () => {
    if (draftOwner !== undefined) {
      clearOwnerDrafts(draftOwner);
      publishDraft(draftOwner, null, "");
    }
    wipeEpoch.current += 1;
    const epoch = wipeEpoch.current;
    const running = [...liveRuns.current.keys(), ...watches.current.keys()];
    for (const run of liveRuns.current.values()) run.controller.abort();
    liveRuns.current.clear();
    watches.current.clear();
    markRuns();
    chatsRef.current = [];
    setChats([]);
    activeChatRef.current = null;
    setActiveChatIdState(null);
    setMsgs([]);
    try {
      localStorage.removeItem(PREF_CHAT);
    } catch {
      /* private mode */
    }
    await clearChats().catch(() => undefined);
    if (wipeEpoch.current !== epoch) return;
    if (userIdRef.current) await Promise.all(running.map(id => postStop(id).catch(() => undefined)));
    if (wipeEpoch.current !== epoch || !userIdRef.current) return;
    await deleteAllCloudChats().catch(() => undefined);
  }, [draftOwner, publishDraft, setMsgs]);

  const persistChat = useCallback((changed: Chat, cloudNow = false, onLocal?: () => void): Promise<void> => {
    const chat = withGone(chatsRef.current.find((item) => item.id === changed.id), changed);
    goneRef.current.delete(chat.id);
    const wipe = wipeEpoch.current;
    const identity = ownerEpoch.current;
    const owner = userIdRef.current;
    const stillOwned = () => wipeEpoch.current === wipe && ownerEpoch.current === identity;
    const rest = chatsRef.current.filter((item) => item.id !== chat.id);
    const next = [chat, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    chatsRef.current = next;
    setChats(next);
    // A Stop can finish a local turn while its original snapshot is still saving.
    // Keep those writes (and any subsequent retry) in order for this chat only.
    const queue = persistenceTail.current;
    const tail = queue.get(chat.id) ?? Promise.resolve();
    const write = tail.then(async () => {
      if (!stillOwned()) return;
      const access = localChatAccess(readOwner(), owner);
      if (access === "drop") return;
      writeOwner(owner ?? GUEST_OWNER);
      await saveChat(chat);
      onLocal?.();
      if (wipeEpoch.current !== wipe) {
        await deleteChat(chat.id).catch(() => undefined);
        return;
      }
      if (!stillOwned() || !owner || !cloudNow || goneRef.current.has(chat.id)) return;
      const outcome = await saveCloudChatNotice(chat).catch(() => undefined);
      if (outcome && !outcome.ok && outcome.reason === "gone") {
        // Deleted on another device while this one was writing: what is being written now keeps it alive.
        if (liveRuns.current.has(chat.id)) await restoreCloudChat({ data: chat }).catch(() => undefined);
        else forget([chat.id]);
      }
      if (wipeEpoch.current !== wipe && ownerEpoch.current === identity) {
        await deleteCloudChat({ data: chat.id }).catch(() => undefined);
      }
    });
    const settled = write.catch(() => undefined);
    queue.set(chat.id, settled);
    void settled.then(() => {
      if (queue.get(chat.id) === settled) queue.delete(chat.id);
    });
    return write;
  }, [forget]);
  persistRef.current = persistChat;

  const send = useCallback(
    async (text: string, opts?: { history?: ChatMessage[]; reuseUser?: ChatMessage; image?: boolean; web?: boolean; ask?: boolean; scenario?: boolean; job?: boolean; voice?: boolean; consumeDraft?: boolean }) => {
      const trimmed = text.trim();
      const pending = opts?.voice ? [] : opts?.reuseUser ? opts.reuseUser.files ?? [] : attachmentsRef.current;
      let voiceReply: { text: string; error?: string } | undefined;
      const currentId = activeChatRef.current ?? "";
      if (preparing.current || liveRuns.current.has(currentId) || watches.current.has(currentId) || (!premiumActive && busyRef.current)) {
        const otherId = liveRuns.current.keys().next().value ?? watches.current.keys().next().value;
        const other = chatsRef.current.find((item) => item.id === otherId);
        const raw = other?.title?.trim();
        const name = raw ? showChatTitle(raw) : "другом";
        toast(`Ответ ещё пишется в чате «${name}»`);
        return;
      }
      if (!trimmed && pending.length === 0) return;
      const wantImage = Boolean(opts?.reuseUser?.image || opts?.image);
      const wantWeb = Boolean(opts?.reuseUser?.web || opts?.web) && !wantImage;
      const wantAsk = Boolean(opts?.ask ?? opts?.reuseUser?.ask) && !wantImage;
      const wantScenario=!opts?.voice && !wantImage && (opts?.scenario ?? (opts?.reuseUser ? opts.reuseUser.scenario===true : scenarioRef.current))===true;
      if (wantImage && !trimmed) {
        toast.error("Опишите картинку");
        return;
      }
      const providerEarly =
        providersRef.current.find((item) => item.id === activeProviderId) ?? providersRef.current[0];
      if (
        !userIdRef.current &&
        providerEarly?.kind !== "custom" &&
        ((wantImage ? picturesLeftRef : guestLeftRef).current ?? 1) <= 0
      ) {
        setNeedAccount(true);
        toast(wantImage ? PICTURE_ACCOUNT_MESSAGE : ACCOUNT_REQUIRED_MESSAGE);
        return;
      }
      preparing.current = true;
      busyRef.current = true;
      stopRef.current = false;
      abandonRef.current = false;
      const ownerAtSend = userIdRef.current;
      const identityAtSend = ownerEpoch.current;
      const wipeAtSend = wipeEpoch.current;
      const sameOwner = () => ownerEpoch.current === identityAtSend && wipeEpoch.current === wipeAtSend;
      let pendingRun: LiveRun | undefined;
      let streamingStarted = false;
      const pendingDraftChat = activeChatRef.current;
      const visibleDraft = draftRef.current;
      const submittedDraft = opts?.consumeDraft && visibleDraft?.owner === ownerAtSend
        && visibleDraft.chat === pendingDraftChat && visibleDraft.text.trim() === trimmed
        ? visibleDraft.text : undefined;
      try {
      const provider =
        providersRef.current.find((item) => item.id === activeProviderId) ?? providersRef.current[0];
      if (!provider) return;
      const wantJob = !opts?.voice && !wantImage && !wantScenario && (opts?.job ?? opts?.reuseUser?.job) === true;
      if (provider.kind === "custom") {
        if (!provider.baseUrl.trim()) {
          toast.error("Укажите Base URL в настройках");
          return;
        }
        if (!provider.apiKey.trim()) {
          toast.error("Добавьте API-ключ в настройках");
          return;
        }
        if (!wantImage && !provider.model.trim()) {
          toast.error("Выберите или добавьте модель");
          return;
        }
      }

      const imageChoice =
        provider.kind === "builtin"
          ? provider.imageModel || imageModelsRef.current[0]?.name || "grok-imagine-image"
          : provider.imageModel || "dall-e-3";
      const apiModel = wantImage ? imageChoice : provider.model;
      const imageLabel = imageModelsRef.current.find((item) => item.name === imageChoice)?.displayName;
      const modelLabel = (wantImage ? imageLabel : modelLabelsRef.current[provider.model])?.trim();
      const catalogPrompt = provider.kind === "builtin" ? (modelPromptsRef.current[provider.model] || "").trim() : "";
      // Nobody writes in this chat now, so an older answer that is still marked as being written is over.
      const history = (opts?.history ?? messagesRef.current).map((item) => item.role === "assistant" && item.live && !item.taskId
        ? { ...item, live: undefined, ...(item.content.trim() || item.imageUrl ? { truncated: true } : { stopped: true }) } : item);
      const now = Date.now();
      const shownName = cleanAssistantName(displayNameRef.current) || DEFAULT_NAME;
      const sentAt = Date.now();
      const userMsg: ChatMessage = opts?.reuseUser ? { ...opts.reuseUser, praised: undefined } : {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
        createdAt: now,
        image: wantImage || undefined,
        web: wantWeb || undefined,
        ask: wantAsk || undefined,
        scenario: wantScenario || undefined,
        job: wantJob || undefined,
        files: pending.length ? pending : undefined,
      };
      const asstId = crypto.randomUUID();
      const asst: ChatMessage = {
        id: asstId,
        role: "assistant",
        replyToUserId: userMsg.id,
        content: "",
        createdAt: now + 1,
        model: apiModel,
        modelLabel: modelLabel || undefined,
        providerName: shownName,
        image: wantImage || undefined,
        web: wantWeb || undefined,
      };
      const existing = activeChatRef.current
        ? chatsRef.current.find((item) => item.id === activeChatRef.current)
        : undefined;
      const draftOrigin = pendingDraftChat;
      const memoryOn = !wantImage && memoryActive(userIdRef.current, draftOrigin);
      if (memoryOn && userIdRef.current) {
        const owner = userIdRef.current;
        const needle = forgetNeedle(trimmed);
        const facts = needle ? [] : factsFromUserText(trimmed);
        try {
          if (needle) {
            const current = readMemory(owner);
            writeMemory(owner, {
              ...current,
              entries: current.entries.filter((entry) => !entry.text.toLowerCase().includes(needle.toLowerCase())),
            });
          } else if (facts.length) {
            writeMemory(owner, upsertMemoryFacts(readMemory(owner), facts));
          }
          const job = flushOwner(owner);
          if (needle || facts.length || isAboutUser(trimmed)) {
            await Promise.race([job, new Promise((resolve) => setTimeout(resolve, 2500))]);
          }
        } catch {
          /* хранилище переполнено — ответ всё равно уходит */
        }
      }
      if (!sameOwner() || activeChatRef.current !== draftOrigin || abandonRef.current || stopRef.current) return;
      const memory = memoryOn ? memoryForChat(userIdRef.current, draftOrigin) : undefined;
      const chatId = existing?.id ?? crypto.randomUUID();
      const nextMessages = [...history, userMsg, asst];
      manualChatChoice.current = true;
      chatLinkRef.current.handled = true;
      activeChatRef.current = chatId;
      setActiveChatIdState(chatId);
      let displayForSubmission = visibleDraft;
      if (draftOrigin !== chatId && submittedDraft !== undefined) {
        const current = draftRef.current;
        if (current && current.owner === ownerAtSend && current.chat === draftOrigin) {
          if (current.text !== submittedDraft && current.text && writeDraft(ownerAtSend, chatId, current.text)) {
            clearDraftIfUnchanged(ownerAtSend, draftOrigin, current.text);
          }
          publishDraft(ownerAtSend, chatId, current.text);
          if (current === visibleDraft) displayForSubmission = draftRef.current;
        }
      }
      // The message is on screen now, so the same text must leave the editor. Its
      // saved draft stays until the message itself is written on this device.
      if (submittedDraft && draftRef.current && draftRef.current === displayForSubmission && draftRef.current.text === submittedDraft) {
        publishDraft(ownerAtSend, chatId, "");
        displayForSubmission = draftRef.current;
      }
      setMsgs(nextMessages);
      setChatFailure((previous) => previous?.chatId === chatId ? null : previous);

      if (!opts?.reuseUser && !opts?.voice) setAttachments([]);
      const controller = new AbortController();
      haptic("medium");

      const chatBase: Chat = {
        id: chatId,
        title: existing?.title ?? makeTitle(userMsg.content || userMsg.files?.[0]?.name || ""),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        messages: nextMessages,
        unread: false,
      };
      const forgetSubmittedDraft = () => {
        if (!submittedDraft) return;
        const current = draftRef.current;
        // This editor changed in the original scope, even if the new text happens to be identical.
        if (current && current !== displayForSubmission && current.owner === ownerAtSend && current.chat === draftOrigin) return;
        // Only compare the original scope. A second turn can already be typed
        // in the new chat, or another tab can have edited the original text.
        clearDraftIfUnchanged(ownerAtSend, draftOrigin, submittedDraft);
      };
      pendingRun = { chatId, asstId, base: chatBase, messages: nextMessages, controller, requestStarted: false };
      liveRuns.current.set(chatId, pendingRun);
      markRuns();
      let keptHere: () => void = () => undefined;
      const storedHere = new Promise<void>((resolve) => { keptHere = resolve; });
      const saving = persistChat(chatBase, true, () => { forgetSubmittedDraft(); keptHere(); });
      const preparation = await waitForChatPreparation(
        // A failed local write rejects first; otherwise the account copy gets a moment to finish.
        Promise.race([saving, storedHere.then(() => settleWithin(saving, 2_500))]), controller.signal);
      if (!sameOwner() || abandonRef.current || liveRuns.current.get(chatId) !== pendingRun) return;
      if (preparation.status !== "ready" || controller.signal.aborted) {
        const stopped = preparation.status === "stopped" || controller.signal.aborted;
        const message = stopped
          ? txNow({ ru: "Ответ прерван", en: "Reply stopped", kk: "Жауап тоқтатылды" })
          : txNow({ ru: "Не удалось сохранить сообщение перед отправкой", en: "Could not save the message before sending", kk: "Хабарды жібермес бұрын сақтау мүмкін болмады" });
        const listed = chatsRef.current.find((chat) => chat.id === chatId);
        if (!listed) return;
        const finished = finishUnstartedReply({ ...listed, messages: pendingRun.messages }, asstId, stopped ? "stopped" : { error: message }, Date.now());
        if (activeChatRef.current === chatId) setMsgs(finished.messages);
        // Persistence did not acknowledge the turn. Keep the original draft
        // rather than discarding text that may be lost with a page reload.
        void persistChat(finished, true).catch(() => undefined);
        if (!stopped) { toast.error(message); haptic("error"); }
        return opts?.voice ? { text: "", error: message } : undefined;
      }
      if (!draftOrigin) moveNewChatMemory(userIdRef.current, chatId);
      if (userIdRef.current) void flushOwner(userIdRef.current);
      forgetSubmittedDraft();
      preparing.current = false;
      streamingStarted = true;
      pendingRun.requestStarted = true;

      if (opts?.voice && stopRef.current) controller.abort();
      let acc = "";
      let reason = "";
      let reaction: ChatReaction | undefined;
      let voiceFile: ChatFile | undefined;
      let voicing = false;
      let usage: Usage | undefined;
      let error: string | undefined;
      let transient: RetryableChatFailure | undefined;
      let freeQuota: ChatMessage["freeQuota"];
      let stopped = false;
      let truncated = false;
      let imageUrl: string | undefined;
      let sources: ChatMessage["sources"];
      let search: ChatMessage["search"];
      let steps: NonNullable<ChatMessage["steps"]> = [];
      let taskId: string | undefined;
      let paintTimer = 0;
      let lastSave = 0;
      let lastPaint = 0;

      const paint = (forceSave: boolean, dropEmptyReply = false) => {
        if (!sameOwner()) return;
        const live = liveRuns.current.get(chatId);
        if (!live || live.asstId !== asstId) return;
        if (!chatsRef.current.some((item) => item.id === chatId)) return;
        const peeled = peelModelReaction(acc, true);
        const updated = (dropEmptyReply ? live.messages.filter((item) => item.id !== asstId) : live.messages).map((item) => {
          if (item.id === asstId) {
            return {
                ...item,
                content: peeled.text,
                modelReaction: forceSave && !error && !stopped && !truncated && peeled.text ? reaction ?? peeled.reaction : undefined,
                files: !error && !stopped && !truncated && voiceFile ? [voiceFile] : undefined,
                voicing: (voicing && !forceSave && !acc) || undefined,
                reasoning: reason || undefined,
                usage,
                error,
                freeQuota,
                stopped: stopped || undefined,
                truncated: truncated || undefined,
                imageUrl,
                sources,
                search,
                steps: steps.length ? steps : undefined,
                taskId,
              };
          }
          return item;
        });
        live.messages = updated;
        const away = activeChatRef.current !== chatId || document.visibilityState === "hidden";
        const snapshot: Chat = { ...live.base, updatedAt: Date.now(), messages: updated, unread: away };
        if (activeChatRef.current === chatId) {
          messagesRef.current = updated;
          setMessages(updated);
        }
        if (forceSave || Date.now() - lastSave > 1200) {
          lastSave = Date.now();
          void persistChat(snapshot, forceSave).catch(() => undefined);
          return;
        }
        const rest = chatsRef.current.filter((item) => item.id !== snapshot.id);
        const listed = [snapshot, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
        chatsRef.current = listed;
        setChats(listed);
      };

      const schedule = () => {
        if (paintTimer) return;
        const interval = document.documentElement.classList.contains("vv-lowend") ? 120 : 70;
        const wait = Math.max(0, interval - (performance.now() - lastPaint));
        paintTimer = window.setTimeout(() => {
          paintTimer = 0;
          lastPaint = performance.now();
          paint(false);
        }, wait);
      };

      let left = false;
      let detached = false;
      try {
        const requestTurns = nextMessages.filter((item) => item.id !== asstId).slice(-32);
        const researchFollowup = !wantImage && !opts?.voice && markResearchFollowup(requestTurns, trimmed);
        await streamChat(
          {
            kind: provider.kind,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            baseUrl: provider.baseUrl,
            apiKey: provider.kind === "custom" ? provider.apiKey : "",
            extraHeaders: provider.extraHeaders.map(({ name, value }) => ({ name, value })),
            chatPath: provider.chatPath,
            model: provider.model || "grok-4.5",
            imageModel: imageChoice,
            systemPrompt: catalogPrompt ? "" : provider.systemPrompt,
            toolNote: [
              opts?.voice ? VOICE_PROMPT : "",
              pluginNote({ calc: false, clock: false, brief: false, translate: false, ask: wantAsk }, trimmed),
              shownName.toLowerCase() === DEFAULT_NAME ? "" : `Если спрашивают, как тебя зовут, назови пользовательский псевдоним как текст: ${JSON.stringify(shownName)}.`,
            ].filter(Boolean).join("\n\n"),
            personaId: readLivePersona() || undefined,
            temperature: provider.temperature,
            nativeTools: provider.nativeTools,
            maxTokens: provider.maxTokens,
            mode: wantImage ? "image" : "chat",
            webSearch: wantWeb,
            scenario: wantScenario,
            // A voice call has no place for forms and long jobs.
            agentTask: opts?.voice ? false : wantJob || undefined,
            searchEngine: searchEngineRef.current,
            reasoningChoice: effectiveReasoning(
              reasoningRef.current,
              (provider.kind === "builtin" ? modelReasoningRef.current[provider.model] : undefined) ?? reasoningCapability(provider.model, "", provider.baseUrl),
            ),
            track: userIdRef.current ? { chatId, messageId: asstId } : undefined,
            agent: wantImage ? undefined : readAgentPrefs(),
            memory: memoryOn ? memory : undefined,
            memoryOn: memoryOn || undefined,
            voiceReplies: !opts?.voice && !wantImage && !wantWeb && !wantScenario && pending.length === 0 && ownerAtSend &&
              (!requestTurns.filter(item => item.role === "assistant").at(-1)?.files?.some(file => file.kind === "audio") ||
                /(?:голосов(?:ым|ое)|ответь голосом|voice (?:note|reply)|дауыспен)/i.test(trimmed))
                ? readVoiceReplies(ownerAtSend) : "off",
            stickerReplies: !opts?.voice && (()=>{try{return localStorage.getItem("vvvion.stickers.replies")!=="0";}catch{return true;}})(),
            ...(researchFollowup ? { researchFollowup: true } : {}),
            messages: wireTurns(requestTurns),
          },
          {
            signal: controller.signal,
            onDelta(chunk) {
              acc += chunk;
              schedule();
            },
            onReaction(value) { reaction = value; },
            onVoice(file) { voiceFile = file; schedule(); },
            onVoicing() { voicing = true; schedule(); },
            onMusic(music) { openAlbum(playable(music.songs), 0, 0, music.wave); setMode("mini"); },
            onReason(chunk) {
              if (reason.length < 20_000) reason = (reason + chunk).slice(0, 20_000);
              schedule();
            },
            onUsage(next) {
              usage = next;
            },
            onLimit(remainingPct) {
              noteLimit(remainingPct);
            },
            onMeta(meta) {
              if (meta.truncated) truncated = true;
            },
            onError(message, kind) {
              error = message;
              transient = kind;
            },
            onImage(url) {
              imageUrl = url;
              schedule();
            },
            onSources(next, summary) {
              search = summary;
              sources = next.slice(0, 6);
              schedule();
            },
            onTask(id) {
              taskId = id;
              steps = [];
              schedule();
              announceTasks();
            },
            onStep(step) {
              const at = steps.findIndex((item) => item.id === step.id);
              steps = at >= 0 ? steps.map((item, index) => (index === at ? step : item)) : [...steps, step];
              schedule();
            },
            onMemory(entries, revision) {
              const owner = ownerAtSend;
              if (!owner || !sameOwner()) return;
              try {
                noteConfirmed(owner, entries, revision);
              } catch {
                /* запись памяти не должна обрывать ответ */
              }
            },
          },
        );
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          if (abandonRef.current) left = true;
          else stopped = true;
        } else if (err instanceof ChatProviderFailure) {
          error = err.message;
          transient = err.kind;
        } else if (err instanceof FreeChatQuotaError) {
          error = err.message;
          freeQuota = err.quota;
        } else if (userIdRef.current && !wantImage && !opts?.voice && isNetworkDrop(err)) {
          detached = true;
        } else {
          error = err instanceof Error ? err.message : "Не удалось получить ответ";
        }
      } finally {
        window.clearTimeout(paintTimer);
        if (!sameOwner() || liveRuns.current.get(chatId)?.asstId !== asstId) {
          if (liveRuns.current.get(chatId)?.asstId === asstId) liveRuns.current.delete(chatId);
          markRuns();
        } else {
        if (controller.signal.aborted && !left) {
          if (abandonRef.current) left = true;
          else stopped = true;
        }
        if (error === ACCOUNT_REQUIRED_MESSAGE && !ownerAtSend) {
          guestLeftRef.current = 0;
          setGuestLeft(0);
          setNeedAccount(true);
        }
        if (error === PICTURE_ACCOUNT_MESSAGE && !ownerAtSend) {
          picturesLeftRef.current = 0;
          setPicturesLeft(0);
          setNeedAccount(true);
        }
        if (detached) {
          const have = chatsRef.current.find((item) => item.id === chatId);
          watches.current.set(chatId, {
            chatId,
            asstId,
            until: Date.now() + ANSWER_WAIT,
            startedAt: have?.updatedAt ?? 0,
            userMessageId: userMsg.id,
          });
          if (liveRuns.current.get(chatId)?.asstId === asstId) liveRuns.current.delete(chatId);
          markRuns();
          pullRef.current();
        } else {
        const skip = left && Boolean(userIdRef.current);
        if (!skip) {
          const empty = !peelModelReaction(acc, true).text.trim() && !imageUrl;
          if (empty && !error && !stopped) {
            if (!wantImage) transient = "empty";
            error = wantImage ? "Картинка не пришла. Попробуйте ещё раз." : "Модель ничего не ответила. Попробуйте ещё раз.";
          }
          const dropEmptyReply = Boolean(transient && empty && !stopped && !wantImage && !opts?.voice);
          if (dropEmptyReply && transient) setChatFailure({ chatId, ownerEpoch: identityAtSend, wipeEpoch: wipeAtSend, userMessageId: userMsg.id, kind: transient });
          paint(true, dropEmptyReply);
          if (opts?.voice) voiceReply = { text: peelQuestionLike(acc).text, error: error || (stopped ? "Ответ прерван" : undefined) };
          if (document.visibilityState === "visible" && !stopped && !left) {
            if (error && !acc.trim() && !imageUrl) haptic("error");
            else if (acc.trim() || imageUrl) {
              haptic("success");
              // Only an answer that was worth waiting for: a quick one is already in front of the reader.
              if (!opts?.voice && !taskId && Date.now() - sentAt > 8_000) playSound("ready");
            }
          }
        }
        if (liveRuns.current.get(chatId)?.asstId === asstId) liveRuns.current.delete(chatId);
        markRuns();
        if (!taskId && nativeShell() && pageAway() && !stopped && !left && (!error || acc.trim() || imageUrl)) {
          const chatTitle = showChatTitle(chatsRef.current.find((item) => item.id === chatId)?.title?.trim() || "");
          const preview = messagePreviewOn() ? plainText(peelModelReaction(acc, true).text).slice(0, 1500) : "";
          appNotify({
            id: `ai:${chatId}:${asstId}`,
            channel: "ai",
            kind: "ai_ready",
            title: (modelLabel || "Чат с ИИ").slice(0, 80),
            model: modelLabel || undefined,
            chat: chatTitle || undefined,
            body: "Ответ готов",
            preview: preview || undefined,
            ts: Date.now(),
            url: `/?chat=${chatId}`,
          });
        }
        if (!userIdRef.current) {
          void fetch("/api/chat", { method: "GET", credentials: "same-origin" })
            .then((res) => res.json())
            .then((data) => { if (sameOwner()) showGuest(data); })
            .catch(() => undefined);
        }
        }
        }
      }
      } catch (err) {
        if (!streamingStarted && sameOwner() && !abandonRef.current && activeChatRef.current === pendingDraftChat) {
          toast.error(err instanceof Error ? err.message : "Не удалось отправить");
          haptic("error");
        }
      } finally {
        if (!streamingStarted) {
          if (pendingRun && liveRuns.current.get(pendingRun.chatId) === pendingRun) liveRuns.current.delete(pendingRun.chatId);
          preparing.current = false;
          markRuns();
        }
      }
      return voiceReply;
    },
    [activeProviderId, persistChat, publishDraft, setMsgs, premiumActive, markRuns],
  );

  const stop = useCallback(() => {
    const id = activeChatRef.current;
    stopRef.current = true;
    if (!id) return;
    const live = liveRuns.current.get(id);
    if (!live && !watches.current.has(id)) return;
    if (userIdRef.current && (live?.requestStarted || watches.current.has(id))) void postStop(id).catch(() => undefined);
    live?.controller.abort();
    watches.current.delete(id);
    markRuns();
  }, []);

  const regenerate = useCallback(
    (messageId?: string) => {
      const current = messagesRef.current;
      if (!messageId) {
        let history = current;
        if (history.at(-1)?.role === "assistant") history = history.slice(0, -1);
        const last = history.at(-1);
        if (!last || last.role !== "user") return;
        void send(last.content, { history: history.slice(0, -1), reuseUser: last, image: last.image, web: last.web, ask: last.ask, scenario: last.scenario===true });
        return;
      }
      const index = current.findIndex((item) => item.id === messageId);
      if (index < 0) return;
      let userIndex = current[index]?.role === "user" ? index : index - 1;
      while (userIndex >= 0 && current[userIndex]?.role !== "user") userIndex -= 1;
      const last = current[userIndex];
      if (!last || last.role !== "user") return;
      for (const item of current.slice(userIndex)) if (item.taskId) void stopAgentTask(item.taskId);
      void send(last.content, { history: current.slice(0, userIndex), reuseUser: last, image: last.image, web: last.web, ask: last.ask, scenario: last.scenario===true });
    },
    [send],
  );

  const dropMessage = useCallback(
    (messageId: string) => {
      if (liveRuns.current.has(activeChatRef.current ?? "") || watches.current.has(activeChatRef.current ?? "")) {
        toast("Сначала дождитесь ответа");
        return;
      }
      const list = messagesRef.current;
      const index = list.findIndex((item) => item.id === messageId);
      if (index < 0) return;
      haptic("heavy");
      let end = index + 1;
      if (list[index]?.role === "user") {
        while (end < list.length && list[end]?.role === "assistant") end += 1;
      }
      const removed = list.slice(index, end);
      for (const item of removed) if (item.taskId) void stopAgentTask(item.taskId);
      const next = [...list.slice(0, index), ...list.slice(end)];
      setMsgs(next);
      const id = activeChatRef.current;
      const chat = id ? chatsRef.current.find((item) => item.id === id) : undefined;
      if (!chat || !id) return;
      void persistChat({ ...chat, messages: next, updatedAt: Date.now() }, true);
      let undone = false;
      toast(txNow({ ru: "Сообщение удалено", en: "Message deleted", kk: "Хабарлама жойылды" }), {
        duration: 5000,
        action: {
          label: txNow({ ru: "Отменить", en: "Undo", kk: "Қайтару" }),
          onClick: () => {
            if (undone) return;
            undone = true;
            const current = chatsRef.current.find((item) => item.id === id);
            if (!current) return;
            const same = current.messages.length === next.length && current.messages.every((item, at) => item.id === next[at]?.id);
            if (!same) return;
            const restored = [...current.messages.slice(0, index), ...renewed(removed), ...current.messages.slice(index)];
            if (activeChatRef.current === id) setMsgs(restored);
            void persistChat({ ...current, messages: restored, updatedAt: Date.now() }, true);
          },
        },
      });
    },
    [persistChat, setMsgs],
  );

  const resendFrom = useCallback(
    (messageId: string, nextText: string) => {
      const current = messagesRef.current;
      const index = current.findIndex((item) => item.id === messageId);
      if (index < 0) return;
      const edited = editUserTurn(current[index], nextText);
      if (!edited) return;
      void send(edited.content, { history: current.slice(0, index), reuseUser: edited });
    },
    [send],
  );

  useEffect(() => {
    if (isPending) return;
    if (user) {
      setNeedAccount(false);
      setGuestLeft(null);
      guestLeftRef.current = null;
      setPicturesLeft(null);
      picturesLeftRef.current = null;
      return;
    }
    let cancelled = false;
    void fetch("/api/chat", { method: "GET", credentials: "same-origin" })
      .then((res) => res.json())
      .then((data) => { if (!cancelled) showGuest(data); })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isPending, user, showGuest]);

  useEffect(() => {
    if (!ready || isPending) return;
    let cancelled = false;
    const userId = user?.id ?? null;
    const openInitial = (rows: Chat[]) => {
      const link = chatLinkRef.current;
      const linkedId = link.handled ? undefined : link.id;
      const userChose = manualChatChoice.current;
      const active = busyRef.current || Boolean(activeChatRef.current) || messagesRef.current.length > 0;
      const prefer = !userChose && !active ? resumeDraftContext(userId, rows, linkedId) : undefined;
      // null explicitly means the draft in a new chat. Do not replace it with
      // the latest transcript while asynchronously loading the history.
      if (prefer === null) return;
      const open = initialChat(rows, { linkedId: prefer ?? linkedId, userChose, active });
      if (!open) return;
      if (link.id === open.id) link.handled = true;
      activeChatRef.current = open.id;
      setActiveChatIdState(open.id);
      setMsgs(open.messages);
      if (open.unread) {
        const shown = { ...open, unread: false, updatedAt: Date.now() };
        const cleared = rows.map((item) => (item.id === shown.id ? shown : item));
        chatsRef.current = cleared;
        setChats(cleared);
        void saveChat(shown);
        if (userId) void saveCloudChatNotice(shown).catch(() => undefined);
      }
    };
    void (async () => {
      const epoch = wipeEpoch.current;
      const access = localChatAccess(readOwner(), userId);
      if (access === "drop") {
        for (const run of liveRuns.current.values()) run.controller.abort();
        liveRuns.current.clear();
        watches.current.clear();
        markRuns();
        await clearChats().catch(() => undefined);
        writeOwner(userId ?? GUEST_OWNER);
        try {
          localStorage.removeItem(PREF_CHAT);
        } catch {
          /* private mode */
        }
        if (cancelled) return;
        chatsRef.current = [];
        setChats([]);
        activeChatRef.current = null;
        setActiveChatIdState(null);
        setMsgs([]);
      } else if (userId) {
        writeOwner(userId);
      }
      if (cancelled) return;
      const local = access === "drop" ? [] : await loadChats().catch(() => [] as Chat[]);
      if (cancelled || wipeEpoch.current !== epoch) return;
      if (!userId) {
        chatsRef.current = local;
        setChats(local);
        setLoadedHistoryOwner(GUEST_OWNER);
        openInitial(local);
        return;
      }
      let remote: Chat[] = [], gone: string[] = [], reached = true;
      try {
        [remote, gone] = await Promise.all([listCloudChats(), goneCloudChats()]);
      } catch {
        reached = false;
        if (!cancelled) toast.error("Не удалось загрузить историю аккаунта");
        remote = [];
      }
      if (cancelled || wipeEpoch.current !== epoch) return;
      const map = new Map(local.map((item) => [item.id, item]));
      const unsent = new Set<string>();
      for (const id of gone) { if (map.delete(id)) void deleteChat(id).catch(() => undefined); }
      // A copy the account once had and has no more was deleted before deletions were remembered.
      if (reached && remote.length < 80) for (const chat of [...map.values()]) if (chat.rev && !remote.some((item) => item.id === chat.id)) { map.delete(chat.id); void deleteChat(chat.id).catch(() => undefined); }
      for (const chat of remote) {
        if (goneRef.current.has(chat.id)) continue;
        const have = map.get(chat.id);
        if (have && have.rev === chat.updatedAt && have.updatedAt === chat.updatedAt) continue;
        const joined = joinRemote(have, chat);
        map.set(chat.id, joined.chat);
        if (joined.unsent) unsent.add(chat.id);
        void saveChat(joined.chat);
      }
      // A draft sent while the cloud response was in flight belongs to this
      // account as well. Keep its newer copy and live stream in the list.
      if (manualChatChoice.current || liveRuns.current.size > 0) {
        for (const localChange of chatsRef.current) {
          const have = map.get(localChange.id);
          if (!have || liveRuns.current.has(localChange.id) || localChange.updatedAt >= have.updatedAt) {
            map.set(localChange.id, localChange);
          }
        }
      }
      const uploads: Chat[] = [];
      if (access !== "drop") {
        for (const chat of map.values()) {
          const fromServer = remote.find((item) => item.id === chat.id);
          if (isDropError(lastAssistant(chat)?.error)) continue;
          if (reached && !fromServer || unsent.has(chat.id)) uploads.push(chat);
        }
      }
      const next = [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt);
      chatsRef.current = next;
      setChats(next);
      setLoadedHistoryOwner(userId);
      openInitial(next);
      if (access === "drop") return;
      const pendingChats = next.filter((chat) => {
        const last = chat.messages.at(-1);
        if (!last || last.role !== "assistant") return false;
        if (Date.now() - chat.updatedAt > 5 * 60 * 1000) return false;
        if (last.live) return true;
        if (last.content.trim() || last.error || last.imageUrl || last.stopped) return false;
        return true;
      });
      for (const pending of pendingChats) {
        if (liveRuns.current.has(pending.id) || watches.current.has(pending.id)) continue;
        const last = pending.messages.at(-1);
        if (last) {
          watches.current.set(pending.id, {
            chatId: pending.id,
            asstId: last.id,
            until: Date.now() + ANSWER_WAIT,
            startedAt: pending.updatedAt,
            userMessageId: last.replyToUserId,
          });
          markRuns();
        }
      }
      for (const chat of uploads) {
        if (cancelled) return;
        void saveCloudChatNotice(chat).catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, isPending, user?.id, setMsgs]);

  useEffect(() => {
    if (!ready || isPending || loadedHistoryOwner !== (user?.id ?? GUEST_OWNER)) return;
    const link = chatLinkRef.current;
    if (!link.id || link.handled || !chats.some((chat) => chat.id === link.id)) return;
    link.handled = true;
    if (activeChatRef.current !== link.id) selectChat(link.id);
  }, [requestedChatId, ready, isPending, loadedHistoryOwner, user?.id, chats, selectChat]);

  useEffect(() => {
    if (!ready || isPending || !user?.id) return;
    let cancelled = false;
    // Neon egress: listCloudChats() ships up to 80 chats with every message. The 15 s timer
    // first asks for a ~32 byte fingerprint of the stored chats and only downloads them when
    // it changed. Focus / tab-visible pulls, a live or detached reply and a chat that ended
    // with a dropped-stream error always take the full path, exactly as before.
    let lastStamp: string | null = null;
    const run = (idle: boolean) => {
      if (cancelled || !userIdRef.current) return;
      if (document.visibilityState === "hidden" && watches.current.size === 0) return;
      const epoch = wipeEpoch.current;
      const fetchChats = async (): Promise<Chat[] | null> => {
        const stamp = await cloudChatsStamp().then((row) => row.stamp).catch(() => null);
        const mustLoad =
          !idle ||
          stamp === null ||
          lastStamp === null ||
          watches.current.size > 0 ||
          liveRuns.current.size > 0 ||
          chatsRef.current.some((item) => isDropError(lastAssistant(item)?.error));
        if (!mustLoad && stamp === lastStamp) return null;
        const [rows, gone] = await Promise.all([listCloudChats(), goneCloudChats()]);
        lastStamp = stamp;
        if (!cancelled && epoch === wipeEpoch.current) forget(gone);
        return rows;
      };
      void fetchChats().catch((): Chat[] => [])
        .then((remote) => {
          if (!remote) return;
          if (cancelled || epoch !== wipeEpoch.current) return;

          const watch = watches.current.get(activeChatRef.current ?? "");
          const map = new Map(chatsRef.current.map((item) => [item.id, item]));
          let changed = false;
          for (const chat of remote) {
            // Its own write is still on the way: what comes back now is older.
            if (liveRuns.current.has(chat.id) || goneRef.current.has(chat.id) || persistenceTail.current.has(chat.id)) continue;
            const have = map.get(chat.id);
            if (have && have.rev === chat.updatedAt && replyRichness(chat) <= replyRichness(have)) continue;
            // By the clock of the account alone: the clocks of the devices differ by minutes.
            const joined = joinRemote(have, chat);
            map.set(chat.id, joined.chat);
            void saveChat(joined.chat);
            if (joined.unsent) void saveCloudChatNotice(joined.chat).catch(() => undefined);
            changed = true;
          }
          for (const currentWatch of watches.current.values()) {
            let found = map.get(currentWatch.chatId);
            const message = found?.messages.find((item) => item.id === currentWatch.asstId);
            const arrived = Boolean(message && !message.live && (message.content.trim() || message.error || message.imageUrl || message.stopped));
            const canonical = remote.find((item) => item.id === currentWatch.chatId);
            const removedByServer = Boolean(currentWatch.userMessageId && canonical &&
              canonical.updatedAt > currentWatch.startedAt && canonical.messages.at(-1)?.id === currentWatch.userMessageId &&
              !canonical.messages.some((item) => item.id === currentWatch.asstId));
            const expired = Date.now() > currentWatch.until;
            if (!arrived && !removedByServer && !expired) continue;
            watches.current.delete(currentWatch.chatId);
            markRuns();
            if (arrived) continue;
            if (removedByServer && canonical) {
              found = canonical;
              map.set(currentWatch.chatId, canonical);
              void saveChat(canonical);
              changed = true;
            } else if (found && message && found.messages.at(-1)?.id === message.id &&
              !message.content.trim() && !message.error && !message.imageUrl && !message.stopped) {
              // Only hide the local orphan at the safety deadline. Do not overwrite
              // an in-flight remote turn that could still arrive on the next pull.
              found = { ...found, messages: found.messages.filter((item) => item.id !== message?.id) };
              map.set(currentWatch.chatId, found);
              changed = true;
            }
            if (currentWatch.userMessageId && found?.messages.at(-1)?.id === currentWatch.userMessageId) {
              setChatFailure({
                chatId: currentWatch.chatId,
                ownerEpoch: ownerEpoch.current, wipeEpoch: wipeEpoch.current,
                userMessageId: currentWatch.userMessageId,
                kind: removedByServer ? "unavailable" : "timeout",
              });
            } else toast("Связь прервалась. Проверьте, пришёл ли ответ.");
          }
          if (changed) {
            const active = activeChatRef.current;
            const fresh = active && !liveRuns.current.has(active) ? map.get(active) : undefined;
            if (fresh && (document.visibilityState === "visible" || watch?.chatId === active)) {
              const shown = fresh.unread ? { ...fresh, unread: false, updatedAt: Date.now() } : fresh;
              map.set(shown.id, shown);
              messagesRef.current = shown.messages;
              setMessages(shown.messages);
              if (fresh.unread) {
                void saveChat(shown);
                void saveCloudChatNotice(shown).catch(() => undefined);
              }
            }
            const next = [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt);
            chatsRef.current = next;
            setChats(next);
          }

        })
        .catch(() => undefined);
    };
    const pull = () => run(false);
    pullRef.current = pull;
    const onVis = () => {
      const live = liveRuns.current.get(activeChatRef.current ?? "");
      if (document.visibilityState === "hidden") {
        if (live) {
          const current = chatsRef.current.find((item) => item.id === live.chatId);
          if (current && !current.unread) {
            void persistRef.current({ ...current, unread: true, messages: live.messages, updatedAt: Date.now() }, false);
          }
        }
        return;
      }
      const active = activeChatRef.current;
      const current = active ? chatsRef.current.find((item) => item.id === active) : undefined;
      if (current?.unread) {
        const messages = live?.chatId === active ? live.messages : current.messages;
        if (live?.chatId === active) {
          messagesRef.current = messages;
          setMessages(messages);
        }
        void persistRef.current({ ...current, unread: false, messages, updatedAt: Date.now() }, true);
      }
      pull();
    };
    window.addEventListener("focus", pull);
    document.addEventListener("visibilitychange", onVis);
    const timer = window.setInterval(() => run(true), 15_000);
    const fast = window.setInterval(() => {
      if (watches.current.size) pull();
    }, 4_000);
    return () => {
      cancelled = true;
      pullRef.current = () => undefined;
      window.removeEventListener("focus", pull);
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(timer);
      window.clearInterval(fast);
    };
  }, [ready, isPending, user?.id]);

  const clearLocal = useCallback(async () => {
    for (const id of [...liveRuns.current.keys(), ...watches.current.keys()]) {
      liveRuns.current.get(id)?.controller.abort();
      if (userIdRef.current) void postStop(id).catch(() => undefined);
    }
    liveRuns.current.clear();
    watches.current.clear();
    markRuns();
    if (draftOwner !== undefined) {
      clearOwnerDrafts(draftOwner);
      publishDraft(draftOwner, null, "");
    }
    await wipeDatabase();
    try {
      for (const key of [PREF_CHAT, PREF_CHAT_OWNER, PREF_NAME, PREF_PROVIDER, PREF_FACE, PREF_SEARCH, PREF_REASON, PREF_SCENARIO]) localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    const fresh = builtinProvider();
    setProviders([fresh]);
    setActiveProviderIdState(fresh.id);
    setChats([]);
    chatsRef.current = [];
    activeChatRef.current = null;
    setActiveChatIdState(null);
    setMsgs([]);
    setFace("pebble");
    setSearchEngine("duck");
    setReasoning("auto");
    setScenarioMode(false);scenarioRef.current=false;
    if (userIdRef.current) {
      writeOwner(userIdRef.current);
      const remote = await listCloudChats().catch(() => [] as Chat[]);
      chatsRef.current = remote;
      setChats(remote);
      for (const chat of remote) void saveChat(chat);
      toast("Локальные данные очищены. История аккаунта на месте.");
      return;
    }
    toast("Локальные данные очищены");
  }, [draftOwner, publishDraft, setMsgs, setFace, setSearchEngine, setReasoning]);

  /** The finished job becomes an ordinary reply: it can be copied, quoted and is remembered by the next question. */
  const settleTask = useCallback((task: TaskView) => {
    if (!task.result) return;
    const chat = chatsRef.current.find((item) => item.id === task.chatId);
    const target = chat?.messages.find((item) => item.taskId === task.id);
    if (!chat || !target || target.content === task.result) return;
    const update = (item: ChatMessage) => item.taskId === task.id
      ? { ...item, content: task.result, live: undefined, sources: task.sources.length ? task.sources : item.sources } : item;
    const live = liveRuns.current.get(chat.id);
    if (live) live.messages = live.messages.map(update);
    const shown = activeChatRef.current === chat.id;
    const messages = (shown ? messagesRef.current : chat.messages).map(update);
    if (shown) setMsgs(messages);
    if (!live) void persistChat({ ...chat, messages, updatedAt: Date.now() }, true).catch(() => undefined);
  }, [persistChat, setMsgs]);

  function reactToMessage(messageId: string, reaction: ChatReaction) {
    const target = messagesRef.current.find((item) => item.id === messageId);
    if (!target || !isChatReaction(reaction)) return;
    const old = chatReactions([...(target.reactions ?? []), ...(target.liked ? ["heart"] : [])]);
    const reactions = old.includes(reaction) ? old.filter((item) => item !== reaction) : chatReactions([...old, reaction]);
    const update = (item: ChatMessage) => item.id === messageId ? { ...item, reactions, liked: undefined } : item;
    const next = messagesRef.current.map(update);
    const live = liveRuns.current.get(activeChatRef.current ?? "");
    if (live) live.messages = live.messages.map(update);
    setMsgs(next);
    const chat = chatsRef.current.find((item) => item.id === activeChatRef.current);
    if (chat) void persistChat({ ...chat, messages: next, updatedAt: Date.now() }, true).catch(() => undefined);
  }
  return {
    ready,
    searchHistoryReady: !isPending && loadedHistoryOwner === (user?.id ?? GUEST_OWNER),
    theme,
    setTheme,
    paper,
    setPaper,
    face,
    setFace,
    searchEngine,
    setSearchEngine,
    reasoningChoice,
    setReasoning,
    modelReasoning,
    displayName,
    personalAssistantName: assistantName.value,
    assistantNameLoading: isPending || assistantName.loading,
    setDisplayName: assistantName.save,
    providers,
    activeProvider,
    activeProviderId,
    setActiveProviderId,
    updateProvider,
    addProvider,
    removeProvider,
    chats,
    activeChatId,
    messages,
    streaming,
    streamingChatId,
    continuingId,
    retryableChatFailure: chatFailure?.chatId === activeChatId && chatFailure.ownerEpoch === ownerEpoch.current &&
      chatFailure.wipeEpoch === wipeEpoch.current && messages.at(-1)?.id === chatFailure.userMessageId && !streaming ? chatFailure : null,
    draft,
    draftReady,
    setDraft,
    guestLeft,
    picturesLeft,
    needAccount,
    dismissAccountGate,
    guestQuotaExhausted: !user && activeProvider.kind !== "custom" && guestLeft !== null && guestLeft <= 0 && (picturesLeft ?? 0) <= 0,
    imageMode,
    webMode,
    scenarioMode,
    setScenarioMode:(value:boolean)=>{setScenarioMode(value);scenarioRef.current=value;try{localStorage.setItem(PREF_SCENARIO,value?"1":"0");}catch{/* Storage may be disabled. */}if(value){setImageMode(false);setJobMode(false);}},
    setImageMode: (value: boolean) => {
      setImageMode(value);
      if (value) {
        setJobMode(false);
        setWebMode(false);
        setScenarioMode(false);scenarioRef.current=false;try{localStorage.setItem(PREF_SCENARIO,"0");}catch{/* optional */}
        setAttachments([]);
      }
    },
    setWebMode: (value: boolean) => {
      setWebMode(value);
      if (value) setImageMode(false);
    },
    askMode,
    jobMode,
    setJobMode: (value: boolean) => {
      setJobMode(value);
      if (value) {
        setImageMode(false);
        setScenarioMode(false);scenarioRef.current=false;try{localStorage.setItem(PREF_SCENARIO,"0");}catch{/* optional */}
      }
    },
    setAskMode: (value: boolean) => {
      setAskMode(value);
      localStorage.setItem("vvvion.plugin.ask", value ? "1" : "0");
    },
    attachments,
    setAttachments,
    modelLabels,
    modelIcons,
    premiumModels,
    popularModels,
    premiumActive,
    modelPrompts,
    imageModels,
    send,
    stop,
    regenerate,
    dropMessage,
    reactToMessage,
    settleTask,
    resendFrom,
    selectChat,
    newChat,
    renameChat,
    removeChat,
    removeAllChats,
    clearLocal,
  };
}
