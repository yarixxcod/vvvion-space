import { shownAssistantName } from "@/lib/ai/assistant-name";
import { PageLoader } from "./page-loader";
import { PushPrompt } from "./push-prompt";
import { ChatBusyCard } from "./chat-busy-card";
import { feedDraft } from "./feed-draft";
import { GlobalSearch, searchLabel, type SearchPick } from "./global-search";
import { ArtistSheet } from "./artist-card";
import { openPersonCard } from "./person-card";
import { openAccountPanel } from "@/lib/account-panel";
import { rememberJump } from "@/lib/jump";
import { openAlbum } from "@/lib/player/store";
import * as Dialog from "@radix-ui/react-dialog";
import { RolePicker } from "./role-picker";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { Bot, Check, Circle as CircleIcon, Download, MoreHorizontal, PanelLeft, Search, Settings, Share2, SlidersHorizontal, X } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { toast } from "sonner";
import { DesktopQrSignIn } from "@/components/yaronetic/desktop-qr-sign-in";
import { openAccountPanel } from "@/lib/account-panel";
import { windowsShellFrom } from "@/lib/desktop-shell";
import { AuthForm } from "@/components/yaronetic/auth-form";
import { Composer } from "@/components/yaronetic/composer";
import { keepApp } from "@/lib/home-view";
import { ArtifactOpener, dropDraft, handQuestion, peekDraft } from "@/components/yaronetic/artifact-context";
import "@/components/yaronetic/artifacts.css";
import { TaskList, TaskStrip } from "@/components/yaronetic/task-strip";
import { useAgentTasks } from "@/components/yaronetic/use-agent-task";
import { cn } from "@/lib/utils";
import { useNativeAct, type NativeAct } from "@/lib/native-bars";
import { WorkspaceDock } from "@/components/yaronetic/workspace-dock";
import { extractArtifacts, findArtifact, revisePrompt } from "@/lib/artifacts";
import { useKeptArtifacts } from "@/components/yaronetic/use-kept-artifacts";
import { stopVoice } from "@/lib/ai/voice-note";
import { McpStatusBadge } from "@/components/yaronetic/mcp-status-badge";
import { InterestSurvey } from "@/components/yaronetic/interests";
import { Mark } from "@/components/yaronetic/mark";
import { ModelMenu } from "@/components/yaronetic/model-menu";
import { MusicDock } from "@/components/yaronetic/music-dock";
import { exportChat, Sidebar } from "@/components/yaronetic/sidebar";
import { copyText } from "@/lib/copy-text";
import { stripChatCards } from "@/lib/ai/chat-card-fences";
import { peelModelReaction } from "@/lib/ai/question-like";
import { useStudio } from "@/components/yaronetic/use-studio";
import { Wordmark } from "@/components/yaronetic/wordmark";
import { artSrcSet } from "@/lib/art-srcset";
import { useCircleUnread } from "@/components/yaronetic/use-circle-unread";
import { GUEST_QUESTION_LIMIT } from "@/lib/ai/guest-limit";
import { personalSuggestions, topicLabel } from "@/lib/ai/interest-topics";
import { suggestionsFor, showChatTitle } from "@/lib/ai/defaults";
import { effectiveReasoning, reasoningCapability, type ReasoningCapability } from "@/lib/ai/reasoning";
import { getInterests, type InterestProfile } from "@/lib/ai/interests";
import { getMailStatus } from "@/lib/mail/codes";
import { publishChat } from "@/lib/ai/share";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { installClickFallback } from "@/lib/click-fallback";
import { SignalPing } from "@/components/yaronetic/signal";
import { playSound, previewNotificationTone, setSoundsEnabled, soundPack } from "@/lib/sounds";
import { fill, ui, type Lang } from "@/lib/i18n";
import { txNow, useLang, useTx } from "@/lib/lang";
import { APPEARANCE_EVENT, type Appearance } from "@/lib/appearance";
import { isPaper } from "@/lib/ai/paper";
import { previewPathPrefix } from "@/lib/preview-path-prefix";
import { type CircleTab } from "@/lib/places";
import { getAccess } from "@/lib/social/admin";
import { claimReferral } from "@/lib/social/bank";
import { getPersonaShop, setActivePersona, type PersonaShop } from "@/lib/social/personas";
import { writeLivePersona } from "@/lib/social/persona-live";
import { useReleaseFlag } from "@/lib/release";
import { gestureSurface, pushBackLayer } from "@/lib/app-back";
import { circleExitDelta } from "@/lib/circle-history";
import { circleUnderlay } from "@/lib/app-nav";
import { appNotify, isDesktop, pageAway, shareOut } from "@/lib/app-bridge";
import { modLabel, useChatShortcuts } from "@/lib/chat-shortcuts";
import { haptic } from "@/lib/haptic";
import { AppTour } from "@/components/yaronetic/app-tour";
import { localizePersona } from "@/lib/social/persona-label";
import { dayPart, FREE_ROLES, welcomeName } from "@/lib/social/persona-free";


const GUEST_READ_ONLY = {
  ru: "Гостевые вопросы закончились. Чат можно читать. Войди, чтобы отправить новый вопрос.",
  en: "You’re out of guest questions. You can still read this chat. Sign in to ask again.",
  kk: "Қонақ сұрақтары таусылды. Чатты әлі де оқи аласыз. Жаңа сұрақ қою үшін кіріңіз.",
};
const GUEST_DISMISS = {
  ru: "Вернуться к чату",
  en: "Back to chat",
  kk: "Чатқа оралу",
};
const GUEST_QUESTIONS = {
  ru: "Без входа осталось вопросов: {left} из {limit}, картинок: {pictures}",
  en: "Questions without signing in: {left} of {limit} left, pictures: {pictures}",
  kk: "Кірмей қоятын сұрақтар: {limit} ішінен {left} қалды, сурет: {pictures}",
};

const VoiceCallDialog = lazy(() => import("./voice-call-dialog").then(mod => ({ default: mod.VoiceCallDialog })));
const Transcript = lazy(() => import("@/components/yaronetic/transcript").then((mod) => ({ default: mod.Transcript })));
const Circle = lazy(() => import("@/components/yaronetic/circle").then((mod) => ({ default: mod.Circle })));
const CircleInviteLanding = lazy(() => import("./circle-invite-landing").then((mod) => ({ default: mod.CircleInviteLanding })));
const SettingsDialog = lazy(() => import("@/components/yaronetic/settings").then((mod) => ({ default: mod.SettingsDialog })));
const ArtifactPanel = lazy(() => import("@/components/yaronetic/artifact-panel").then((mod) => ({ default: mod.ArtifactPanel })));
const McpDialog = lazy(() => import("@/components/yaronetic/mcp-dialog").then((mod) => ({ default: mod.McpDialog })));

export function App({
  initialModels,
  place,
  openChat,
  openRoom,
  startNew,
  svc,
  eventId,
  desktopAccount,
}: {
  initialModels?: { name: string; displayName: string; icon?: string; premiumOnly?: boolean; popular?: boolean; reasoning?: ReasoningCapability }[];
  place?: CircleTab;
  openChat?: string;
  openRoom?: string;
  startNew?: boolean;
  svc?: string;
  eventId?: string;
  desktopAccount?: boolean;
}) {
  const navigate = useNavigate();
  const lang = useLang();
  useEffect(keepApp, []);
  const studio = useStudio(initialModels, startNew ? undefined : openChat);
  const [sidebar, setSidebar] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [settings, setSettings] = useState(false);
  const settingsHeld = useRef(false);
  if (settings) settingsHeld.current = true;
  const [voiceCall, setVoiceCall] = useState(false);
  useNativeAct(useCallback((name: NativeAct) => {
    if (name === "call") { stopVoice(); setVoiceCall(true); }
    else if (name === "search") setSearchOpen(true);
    else if (name === "jobs") setJobsOpen(true);
    else if (name === "chat-settings") setSettings(true);
  }, []));
  const [headerMenu, setHeaderMenu] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const tourFocusPending = useRef(false);
  const [tour, setTour] = useState<number | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareLink, setShareLink] = useState<{ url: string; copied: boolean } | null>(null);
  const [adminId, setAdminId] = useState<string | null>(null);
  const [banned, setBanned] = useState(false);
  const [interests, setInterests] = useState<InterestProfile | null>(null);
  const [askInterests, setAskInterests] = useState(false);
  const { setTheme, setPaper } = studio;
  useEffect(() => {
    function sync(event: Event) {
      const value = (event as CustomEvent<Appearance>).detail;
      if (value && (value.theme === "dark" || value.theme === "light") && isPaper(value.paper)) {
        setTheme(value.theme);
        setPaper(value.paper);
      }
    }
    window.addEventListener(APPEARANCE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_EVENT, sync);
  }, [setTheme, setPaper]);
  const [rawPersonaShop, setPersonaShop] = useState<PersonaShop | null>(null);
  const { user, isPending } = useCurrentUserState();
  const hasAccount = Boolean(user && !user.isDevFallback);
  const jobs = useAgentTasks(hasAccount, (job) => {
    const words = job.status === "done" ? txNow({ ru: "Задание готово", en: "The job is done", kk: "Тапсырма дайын" })
      : job.status === "waiting" ? txNow({ ru: "Агент ждёт твоего ответа", en: "The agent needs your answer", kk: "Агент жауабыңды күтуде" })
      : txNow({ ru: "Задание остановилось", en: "The job stopped", kk: "Тапсырма тоқтады" });
    if (isDesktop() && pageAway()) appNotify({ id: `job:${job.id}:${job.status}`, channel: "ai", title: words, body: job.title, url: `/?chat=${job.chatId}` });
    else if (job.status !== "failed") playSound("ready");
    if (job.chatId === studio.activeChatId) return;
    toast(words, { description: job.title, action: { label: txNow({ ru: "Открыть", en: "Open", kk: "Ашу" }), onClick: () => studio.selectChat(job.chatId) } });
  });
  useEffect(() => {
    if (isPending || !windowsShellFrom(navigator.userAgent, window.VvvionDesktop)) return;
    const open = () => {
      if (hasAccount) openAccountPanel("settings");
      else setSignIn(true);
    };
    window.addEventListener("vv-desktop-account", open);
    const timer = desktopAccount ? window.setTimeout(open, 0) : undefined;
    return () => {
      window.removeEventListener("vv-desktop-account", open);
      window.clearTimeout(timer);
    };
  }, [desktopAccount, isPending, hasAccount]);
  const { newChat } = studio;
  useEffect(() => {
    // Ctrl + Alt + Space in the Windows program: an empty chat with the cursor in the field.
    const ask = () => {
      newChat();
      window.setTimeout(() => document.getElementById("composer")?.focus({ preventScroll: true }), 60);
    };
    window.addEventListener("vv-desktop-ask", ask);
    return () => window.removeEventListener("vv-desktop-ask", ask);
  }, [newChat]);
  useEffect(() => { if (studio.needAccount) setVoiceCall(false); }, [studio.needAccount]);
  const accountId = !isPending ? user?.id ?? null : null;
  const unread = useCircleUnread(accountId, Boolean(place));
  useEffect(() => { if (!isPending) feedDraft.activate(user?.id ?? null); }, [isPending, user?.id]);
  const release = useReleaseFlag();
  const empty = studio.messages.length === 0;
  const builtinLocked = banned && studio.activeProvider.kind === "builtin";
  const activeChat = studio.chats.find((chat) => chat.id === studio.activeChatId);
  const personaShop = rawPersonaShop && { ...rawPersonaShop, items: rawPersonaShop.items.map(item => localizePersona(item, lang)) };
  const personalAssistantName = shownAssistantName(studio.personalAssistantName, personaShop?.items.find(item => item.id === personaShop.activeId)?.name, studio.displayName);
  const streamingHere = studio.streaming && studio.streamingChatId === studio.activeChatId;
  const { activeChatId, messages, setDraft, setAttachments, send } = studio;

  // Artifacts are read from the finished conversation, not from every streamed token.
  const [artifactOpen, setArtifactOpen] = useState<{ chat: string | null; key: string; version: number } | null>(null);
  const settled = useRef(messages);
  if (!streamingHere) settled.current = messages;
  const settledMessages = settled.current;
  const artifacts = useMemo(
    () => extractArtifacts({ id: activeChatId ?? "", title: "", messages: settledMessages }),
    [activeChatId, settledMessages],
  );
  useKeptArtifacts({ artifacts, chatId: activeChatId, streaming: streamingHere, lastMessage: settledMessages.at(-1), enabled: Boolean(accountId) });
  const openArtifact = useCallback((code: string) => {
    const hit = findArtifact(artifacts, code);
    if (hit) setArtifactOpen({ chat: activeChatId, key: hit.artifact.key, version: hit.version });
  }, [artifacts, activeChatId]);
  const artifact = artifactOpen?.chat === activeChatId ? artifacts.find((item) => item.key === artifactOpen?.key) : undefined;

  useEffect(() => () => stopVoice(), [activeChatId]);

  const modelId = studio.activeProvider.model;
  const reasoning = studio.activeProvider?.kind === "builtin"
    ? studio.modelReasoning[modelId] ?? reasoningCapability(modelId, studio.modelLabels[modelId])
    : reasoningCapability(modelId, "", studio.activeProvider.baseUrl);
  const reasoningChoice = effectiveReasoning(studio.reasoningChoice, reasoning);
  const personal = Boolean(user && interests && interests.topics.length > 0);
  const suggestions = personal && interests ? personalSuggestions(interests.topics, interests.tone) : suggestionsFor(lang);
  const builtin = studio.providers.find((provider) => provider.kind === "builtin");
  const catalogPrompt = (builtin ? studio.modelPrompts[builtin.model] || "" : "").trim();
  const catalogName = builtin ? studio.modelLabels[builtin.model] || builtin.model : "";
  const circle = Boolean(place);
  useEffect(() => {
    if (tour != null || circle || !tourFocusPending.current) return;
    const frame = requestAnimationFrame(() => {
      tourFocusPending.current = false;
      document.querySelector<HTMLElement>("[data-tour-launch]")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [tour, circle]);
  const startedNew = useRef(false);

  useEffect(() => {
    if (!startNew || !studio.ready || startedNew.current) return;
    startedNew.current = true;
    studio.newChat();
    void navigate({ to: "/", search: lang !== "ru" ? { lang } : {}, replace: true });
  }, [startNew, studio.ready, studio.newChat, navigate, lang]);

  // A request prepared on the Artifacts page lands in its chat, ready to be read and sent.
  useEffect(() => {
    if (!studio.ready || !studio.draftReady || startNew) return;
    const handed = peekDraft();
    if (handed?.send && isPending) return;
    if (!handed || (handed.chat ? activeChatId !== handed.chat : messages.length > 0)) return;
    dropDraft();
    // Asked on the start page: the visitor already pressed the button there.
    if (handed.send) {
      void send(handed.text, { image: handed.send === "picture" });
      return;
    }
    setDraft(handed.text);
    if (handed.file) setAttachments([{ id: crypto.randomUUID(), kind: "text", size: handed.file.text.length, ...handed.file }]);
    document.getElementById("composer")?.focus({ preventScroll: true });
  }, [studio.ready, studio.draftReady, startNew, activeChatId, messages.length, setDraft, setAttachments, send, isPending]);

  const circleBtn = useRef<HTMLButtonElement>(null);
  const chatShell = useRef<HTMLDivElement>(null);
  const circleViaUi = useRef(false);

  function openPlace(tab: CircleTab) {
    circleViaUi.current = true;
    void navigate({ to: "/", search: { place: tab, ...(lang !== "ru" ? { lang } : {}) }, replace: Boolean(place) });
  }

  function closeCircle() {
    const steps = circleExitDelta();
    if (steps > 0) window.history.go(-steps);
    else void navigate({ to: "/", search: lang !== "ru" ? { lang } : {}, replace: true });
    window.setTimeout(() => circleBtn.current?.focus(), 0);
  }

  async function pickRole(id: string) {
    if (!user) {
      setSignIn(true);
      return;
    }
    try {
      const next = personaShop?.activeId === id ? "" : id;
      const shop = await setActivePersona({ data: next });
      setPersonaShop(shop);
      writeLivePersona(shop.activeId);
      const role = FREE_ROLES.find((item) => item.id === id);
      toast(next ? fill(ui(lang, "roleOn"), { name: role ? localizePersona(role, lang).name : "" }) : ui(lang, "roleOff"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : ui(lang, "personaFailed"));
    }
  }

  useEffect(() => {
    document.documentElement.classList.toggle("circle-open", Boolean(circle));
    if (chatShell.current) chatShell.current.inert = Boolean(circle);
    if (!circle) return;
    const off = pushBackLayer(() => {
      const steps = circleExitDelta();
      if (steps > 0) window.history.go(-steps);
      else void navigate({ to: "/", search: lang !== "ru" ? { lang } : {}, replace: true });
    });
    if (!circleViaUi.current && !(window.history.state as { vvCircle?: 1 | "local" } | null)?.vvCircle) {
      const current = window.location.pathname + window.location.search + window.location.hash;
      const underlay = circleUnderlay(window.location.href);
      if (underlay && underlay !== current) {
        window.history.replaceState({ vvChat: 1 }, "", underlay);
        window.history.pushState({ vvCircle: 1 }, "", current);
      } else {
        const prev = typeof window.history.state === "object" && window.history.state ? window.history.state : {};
        window.history.replaceState({ ...prev, vvCircle: "local" }, "");
      }
    } else {
      const prev = typeof window.history.state === "object" && window.history.state ? window.history.state : {};
      window.history.replaceState({ ...prev, vvCircle: prev.vvCircle ?? 1 }, "");
    }
    circleViaUi.current = false;
    return () => {
      document.documentElement.classList.remove("circle-open");
      if (chatShell.current) chatShell.current.inert = false;
      off();
    };
  }, [circle, place, navigate, lang]);

  useEffect(() => {
    if (!user) {
      setPersonaShop(null);
      writeLivePersona(null);
      return;
    }
    let cancelled = false;
    void getPersonaShop()
      .then((shop) => {
        if (cancelled) return;
        setPersonaShop(shop);
        writeLivePersona(shop.activeId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, settings, circle]);

  useEffect(() => {
    if (!user) {
      setInterests(null);
      setAskInterests(false);
      return;
    }
    let cancelled = false;
    void Promise.all([getInterests(), getMailStatus()])
      .then(([profile, mail]) => {
        if (cancelled) return;
        setInterests(profile);
        if (!profile.known && mail.verified) setAskInterests(true);
      })
      .catch(() => {
        if (!cancelled) setInterests({ known: true, topics: [], tone: "clear", skipped: true });
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onVerified = () => {
      void getInterests().then((profile) => {
        setInterests(profile);
        if (!profile.known) setAskInterests(true);
      }).catch(() => toast.error("Не удалось загрузить персонализацию"));
    };
    window.addEventListener("vvvion:email-verified", onVerified);
    return () => window.removeEventListener("vvvion:email-verified", onVerified);
  }, [user]);

  useEffect(() => {
    if (!user || isPending) return;
    let code = "";
    try {
      code = localStorage.getItem("vvvion.ref") || "";
    } catch {
      return;
    }
    if (!/^[a-z0-9]{8}$/.test(code)) return;
    let cancelled = false;
    void claimReferral({ data: code })
      .then((result) => {
        if (cancelled) return;
        if (result.status !== "empty") {
          try {
            localStorage.removeItem("vvvion.ref");
          } catch {
            /* private mode */
          }
        }
        if (result.status === "rewarded") toast("Приглашение принято: пригласившему начислено 300 вублей");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, isPending]);

  async function shareDialog() {
    if (sharing || streamingHere) return;
    if (!user) {
      toast("Поделиться можно после входа — ссылка хранится в аккаунте");
      return;
    }
    if (!studio.activeChatId || studio.messages.length === 0) {
      toast("В диалоге пока нечего отправлять");
      return;
    }
    setSharing(true);
    try {
      const { id } = await publishChat({
        data: { title: showChatTitle(activeChat?.title || "") || "Диалог", messages: studio.messages },
      });
      const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
      const url = `${window.location.origin}${prefix}/s/${id}`;
      setShareLink({ url, copied: false });
      try {
        await navigator.clipboard.writeText(url);
        setShareLink((open) => open?.url === url ? { url, copied: true } : open);
      } catch {
        // Some browsers require a fresh tap after publication. The copy button remains available.
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось создать ссылку");
    } finally {
      setSharing(false);
    }
  }

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1023px)");
    const apply = () => {
      const matches = media.matches;
      setNarrow(matches);
      if (matches) {
        setSidebar(false);
        return;
      }
      let shown = true;
      try {
        const stored = localStorage.getItem("vv.sidebar");
        if (stored === "0") shown = false;
        else if (stored === "1") shown = true;
        else shown = !document.documentElement.classList.contains("vv-desktop");
      } catch {
        shown = true;
      }
      setSidebar(shown);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebar((value) => {
      const next = !value;
      if (!window.matchMedia("(max-width: 1023px)").matches) {
        try {
          localStorage.setItem("vv.sidebar", next ? "1" : "0");
        } catch {
          /* private mode */
        }
      }
      return next;
    });
  }, []);

  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const focusSearch = useCallback(() => setSearchOpen(true), []);

  const [singer, setSinger] = useState("");
  /** Any address of the site; the sections open in place, without loading the page again. */
  function follow(path: string) {
    if (path === "act:settings" || path === "act:support") { openAccountPanel(path === "act:support" ? "support" : "settings"); return; }
    const url = new URL(path, window.location.origin), more = lang !== "ru" ? { lang } : {};
    const post = url.searchParams.get("post"), book = url.searchParams.get("book"), video = url.searchParams.get("video"), view = url.searchParams.get("view");
    if (post || book || video || view) rememberJump({ ...(post ? { post } : {}), ...(book ? { book } : {}), ...(video ? { video } : {}), ...(view ? { view } : {}) });
    const section = /^\/c\/(feed|play)$/.exec(url.pathname)?.[1];
    const search = section ? { place: section } : Object.fromEntries(url.searchParams);
    if ("place" in search) circleViaUi.current = true;
    void navigate({ to: section ? "/" : url.pathname, search: { ...search, ...more }, replace: Boolean(place) && (section !== undefined || url.pathname === "/") } as never);
  }
  function pickSearch(found: SearchPick) {
    closeSearch();
    if ("path" in found) { follow(found.path); return; }
    if ("ask" in found) {
      void navigate({ to: "/", search: lang !== "ru" ? { lang } : {}, replace: Boolean(place) });
      if (messages.length) { handQuestion(found.ask, "question"); studio.newChat(); } else void send(found.ask, {});
      return;
    }
    const { item } = found;
    if (item.person) openPersonCard(item.person.id);
    else if (item.artist) setSinger(item.artist);
    else if (item.song) openAlbum([{ src: item.song.src, name: item.song.file }], 0);
    else if (item.file && !item.file.folder) {
      if (item.file.mime.startsWith("audio/")) openAlbum([{ src: item.path, name: item.title }], 0);
      else window.open(item.path, "_blank", "noopener");
    } else follow(item.path);
  }

  const copyLast = useCallback(() => {
    const last = [...studio.messages].reverse().find((item) => item.role === "assistant" && item.content);
    const content = last?.content ? stripChatCards(peelModelReaction(last.content, true).text).trim() : "";
    if (content) void copyText(content);
  }, [studio.messages]);

  const shortcutApi = useMemo(
    () => ({
      stop: studio.stop,
      streaming: streamingHere,
      newChat: () => studio.newChat(),
      toggleSidebar,
      focusSearch,
      editLast: () => window.dispatchEvent(new Event("vvvion-edit-last")),
      copyLast,
      showKeys: () => setKeysOpen(true),
    }),
    [studio.stop, studio.newChat, streamingHere, toggleSidebar, focusSearch, copyLast],
  );
  useChatShortcuts(shortcutApi);

  useEffect(() => {
    if (circle || !window.matchMedia("(pointer: fine)").matches) return;
    document.getElementById("composer")?.focus();
  }, [studio.activeChatId, circle]);

  useEffect(() => {
    if (!narrow || sidebar) return;
    let x0 = 0;
    let y0 = 0;
    let t0 = 0;
    let active = false;
    let locked = false;
    const ignore = ".scroll-x,pre,.code-frame,.katex-display,input,textarea,[data-no-swipe]";
    const down = (event: PointerEvent) => {
      if (!gestureSurface() || event.pointerType === "mouse" || event.clientX < 24) return;
      if ((event.target as Element | null)?.closest(ignore)) return;
      x0 = event.clientX;
      y0 = event.clientY;
      t0 = performance.now();
      active = true;
      locked = false;
    };
    const move = (event: PointerEvent) => {
      if (!active) return;
      const dx = event.clientX - x0;
      const dy = event.clientY - y0;
      if (!locked && Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) active = false;
      else if (Math.abs(dx) > 12 && Math.abs(dx) > 1.5 * Math.abs(dy)) locked = true;
    };
    const up = (event: PointerEvent) => {
      if (!active || !locked) {
        active = false;
        return;
      }
      active = false;
      const dx = event.clientX - x0;
      const velocity = dx / Math.max(1, performance.now() - t0);
      if (dx > 120 || velocity > 0.5) {
        haptic("light");
        setSidebar(true);
      }
    };
    const cancel = () => {
      active = false;
    };
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    window.addEventListener("pointercancel", cancel, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [narrow, sidebar]);

  useEffect(() => installClickFallback(), []);

  useEffect(() => {
    const release = () => {
      if (document.body.style.pointerEvents === "none" && !document.querySelector("[role='dialog'][data-state='open'], [role='alertdialog'][data-state='open']")) {
        document.body.style.pointerEvents = "";
      }
    };
    release();
    const observer = new MutationObserver(release);
    observer.observe(document.body, { attributes: true, attributeFilter: ["style"], childList: true, subtree: true });
    const timer = window.setInterval(release, 1000);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (isPending || !user) {
      setBanned(false);
      return;
    }
    let cancelled = false;
    const pull = () => {
      void getAccess()
        .then((access) => {
          if (!cancelled) { setBanned(access.banned); setAdminId(access.role === "admin" ? user.id : null); }
        })
        .catch(() => undefined);
    };
    pull();
    window.addEventListener("focus", pull);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", pull);
    };
  }, [user, isPending]);

  return (
    <div className="app-root relative flex h-dvh overflow-hidden">
      <div ref={chatShell} className="flex min-w-0 flex-1">
      <div className="ambient" aria-hidden="true">
        <div className="orb orb-a" />
        <div className="orb orb-b" />
        <div className="grain" />
      </div>
      <Sidebar
        loading={!studio.searchHistoryReady}
        open={sidebar}
        overlay={narrow}
        onClose={() => setSidebar(false)}
        chats={studio.chats}
        activeId={studio.activeChatId}
        onSelect={studio.selectChat}
        onNew={studio.newChat}
        onRename={(id, title) => void studio.renameChat(id, title)}
        onDelete={(id) => void studio.removeChat(id)}
        onDeleteAll={() => void studio.removeAllChats()}
        onGuestSignIn={studio.ready && !hasAccount && !isPending ? () => { if (narrow) setSidebar(false); setSignIn(true); } : undefined}
      />
      <div className="relative z-20 flex min-w-0 flex-1 flex-col">
        <header data-chat-header className="chat-header relative z-[70] shrink-0">
          <div className="chat-header-row isles min-w-0 sm:px-4">
            <button
              type="button"
              className="press isle"
              data-tour="history"
              aria-label={sidebar ? ui(lang, "hideHistory") : ui(lang, "showHistory")}
              title={`${sidebar ? ui(lang, "hideHistory") : ui(lang, "showHistory")} (${modLabel()}+B)`}
              onClick={toggleSidebar}
            >
              <PanelLeft />
            </button>
            <div className={cn("isle isle--title", activeChat && "isle--chat")}>
              <p>VVVion</p>
              {activeChat ? <small title={showChatTitle(activeChat.title)}>{showChatTitle(activeChat.title)}</small> : null}
            </div>
            <span className="isles-gap" />
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={focusSearch} aria-label={searchLabel(lang)}
                title={`${searchLabel(lang)} (${modLabel()}+K)`} aria-haspopup="dialog"
                className="press isle vv-in-header">
                <Search aria-hidden="true" />
              </button>
              <span data-site-nav="circle">
                <button
                  ref={circleBtn}
                  type="button"
                  className="press isle isle--text"
                  aria-label={ui(lang, "circle")}
                  aria-haspopup="dialog"
                  data-tour="circle"
                  onClick={() => (circle ? closeCircle() : openPlace("chat"))}
                >
                  <CircleIcon aria-hidden="true" />
                  <span className="hidden min-[400px]:inline">{ui(lang, "circle")}</span>
                  {unread > 0 ? (
                    <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1 text-xs font-medium tabular-nums text-accent-fg">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  ) : null}
                </button>
              </span>
              <button
                type="button"
                className="press isle relative"
                aria-label={ui(lang, "more")}
                aria-haspopup="dialog"
                aria-expanded={headerMenu}
                onClick={() => setHeaderMenu(true)}
              >
                <MoreHorizontal />
                {release ? <span aria-hidden="true" className="pointer-events-none absolute right-2 top-2 size-2 rounded-full bg-accent" /> : null}
              </button>
            </div>
          </div>
        </header>
        <main
          aria-label={ui(lang, "chat")}
          className="chat-paper flex min-h-0 flex-1 flex-col"
          onClick={(event) => {
            const target = event.target;
            if (target !== event.currentTarget) return;
            document.getElementById("composer")?.focus({ preventScroll: true });
          }}
        >
          {empty ? (
            <EmptyChat
              disabled={builtinLocked || studio.guestQuotaExhausted || streamingHere}
              suggestions={suggestions}
              personal={personal}
              name={welcomeName(lang, isPending ? "pending" : hasAccount ? "account" : "guest", user?.displayName)}
              activeRole={personaShop?.activeId ?? null}
              onRole={(id) => void pickRole(id)}
              onTour={() => setTour(0)}
              onPick={(prompt) => void studio.send(prompt)}
            />
          ) : (
            <Suspense fallback={<PageLoader />}>
              <ArtifactOpener.Provider value={openArtifact}>
              <Transcript
                diagnostics={Boolean(user && adminId === user.id)}
                key={studio.activeChatId}
                messages={studio.messages}
                streaming={streamingHere}
                continuing={studio.continuingId === studio.activeChatId}
                face={studio.face}
                personaId={personaShop?.activeId ?? undefined}
                labels={{
                  ...studio.modelLabels,
                  ...Object.fromEntries(studio.imageModels.map((item) => [item.name, item.displayName])),
                }}
                assistantName={personalAssistantName}
                footer={studio.retryableChatFailure && !builtinLocked ? (
                  <ChatBusyCard
                    onRetry={() => studio.regenerate(studio.retryableChatFailure?.userMessageId)}
                    modelPicker={studio.activeProvider.models.length > 1 ? (
                      <MobileModel
                        studio={studio}
                        fieldId="chat-busy-model"
                        triggerLabel={{ ru: "Другая модель", en: "Choose a model", kk: "Басқа модель" }[lang]}
                      />
                    ) : null}
                  />
                ) : null}
                onRegenerate={studio.regenerate}
                onResend={studio.resendFrom}
                onDelete={studio.dropMessage}
                onReact={studio.reactToMessage}
                onTaskDone={studio.settleTask}
                onAsk={(text) =>
                  void studio.send(text, {
                    web: studio.webMode,
                    ask: studio.askMode,
                    scenario: studio.scenarioMode,
                  })
                }
                onQuote={(text) => {
                  const quote = `> ${text}\n\n`;
                  studio.setDraft(studio.draft.trim() ? `${quote}${studio.draft}` : quote);
                  window.setTimeout(() => {
                    const field = document.getElementById("composer");
                    field?.focus({ preventScroll: true });
                  }, 30);
                }}
                onContinue={() => void studio.send({
                  ru: "Продолжи последний ответ с места обрыва. Не повторяй начало и не запускай инструменты заново.",
                  en: "Continue your last answer from where it stopped. Do not repeat the beginning or run tools again.",
                  kk: "Соңғы жауапты үзілген жерінен жалғастыр. Басын қайталама және құралдарды қайта іске қоспа.",
                }[lang], { image: false, web: false, ask: false, scenario: false })}
              />
              </ArtifactOpener.Provider>
            </Suspense>
          )}
          <div className="composer-dock dc-dock relative z-10 px-3 pt-2 sm:px-4">
            <div className="mx-auto w-full max-w-xl lg:max-w-[min(60rem,100%)]">
              {builtinLocked ? (
                <p className="mb-2 rounded-2xl border border-line bg-elev px-3 py-2 text-sm text-danger">
                  {ui(lang, "bannedBuiltin")}
                </p>
              ) : null}
              {!user && !isPending && studio.guestLeft !== null && !studio.needAccount ? (
                <div className="guest-strip mb-2 flex min-h-11 items-center justify-between gap-2 rounded-2xl border border-line bg-elev pl-3 pr-1 text-xs text-muted">
                  <span>{studio.guestQuotaExhausted ? GUEST_READ_ONLY[lang] : fill(GUEST_QUESTIONS[lang], { left: studio.guestLeft, limit: GUEST_QUESTION_LIMIT, pictures: studio.picturesLeft ?? 0 })}</span>
                  <button id="guest-sign-in" type="button" className="press min-h-11 min-w-11 shrink-0 rounded-xl px-3 font-semibold text-accent hover:bg-subtle" onClick={() => setSignIn(true)}>{ui(lang, "signIn")}</button>
                </div>
              ) : null}
              {user && !studio.imageMode ? <McpStatusBadge key={user.id} ownerId={user.id} onClick={() => setMcpOpen(true)} /> : null}
              {hasAccount && user ? <PushPrompt key={user.id} userId={user.id} ready={!streamingHere && studio.messages.length > 1} /> : null}
              <TaskStrip tasks={jobs.open} chatId={studio.activeChatId} onOpen={studio.selectChat} />
              <Composer
                dictationScope={studio.activeChatId ?? undefined}
                value={studio.draft}
                onChange={studio.setDraft}
                streaming={streamingHere}
                disabled={isPending || !studio.draftReady || builtinLocked || (studio.guestQuotaExhausted && !streamingHere)}
                imageMode={studio.imageMode}
                webMode={studio.webMode}
                scenarioMode={studio.scenarioMode}
                onScenarioMode={studio.setScenarioMode}
                jobMode={studio.jobMode}
                onJobMode={hasAccount ? studio.setJobMode : undefined}
                onImageMode={studio.setImageMode}
                onWebMode={studio.setWebMode}
                files={studio.attachments}
                onFiles={studio.setAttachments}
                placeholder={
                  builtinLocked ? ui(lang, "chatClosed") : studio.imageMode ? ui(lang, "describeImage") : studio.jobMode ? ui(lang, "writeJob") : studio.scenarioMode ? ui(lang, "writeScenario") : studio.webMode ? ui(lang, "askWeb") : ui(lang, "writeMessage")
                }
                onStop={studio.stop}
                reasoning={reasoningChoice}
                reasoningCapability={reasoning}
                onReasoning={studio.setReasoning}
                ask={studio.askMode}
                onAsk={studio.setAskMode}
                modelSlot={(badge, desktop) => <MobileModel studio={studio} fieldId={desktop ? "model-desktop" : undefined} settings={{ badge, desktop }} />}
                desktopModelLabel={composerModelLabel(studio, lang)}
                sectionOpen={circle}
                roleLabel={personaShop?.items.find(item=>item.id===personaShop.activeId)?.name}
                roleSlot={(close, roomy) => <RolePicker roomy={roomy} items={personaShop?.items ?? []} activeId={personaShop?.activeId ?? null} onShop={() => { close(); openPlace("shop"); }} onSelect={user ? async (id) => { try { const shop = await setActivePersona({ data: id ?? "" }); setPersonaShop(shop); writeLivePersona(shop.activeId); close(); } catch (err) { toast.error(err instanceof Error ? err.message : ui(lang, "personaFailed")); } } : undefined} />}

                statusSlot={
                  <SignalPing
                    kind={studio.activeProvider.kind}
                    baseUrl={studio.activeProvider.baseUrl}
                    model={studio.activeProvider.model}
                    image={studio.imageMode}
                    imageModel={studio.imageMode && studio.activeProvider.kind === "builtin"
                      ? studio.activeProvider.imageModel || studio.imageModels[0]?.name || "grok-imagine-image"
                      : studio.activeProvider.imageModel || ""}
                  />
                }
                onSend={() => {
                  const job = studio.jobMode && hasAccount;
                  // Every job is switched on by hand: the next question is an ordinary one again.
                  if (job) studio.setJobMode(false);
                  void studio.send(studio.draft, { image: studio.imageMode, web: studio.webMode, ask: studio.askMode, scenario: studio.scenarioMode, job, consumeDraft: true });
                }}
                onSticker={(body) => void studio.send(body, { image: false, web: false, ask: false, scenario:false })}
                onCall={() => { stopVoice(); setVoiceCall(true); }}
                captureFiles={!circle}
              />
              <WorkspaceDock active="chat" />
            </div>
          </div>
        </main>
      </div>
      {artifact && artifactOpen ? (
        <Suspense fallback={null}>
          <ArtifactPanel key={`${artifact.key}:${artifactOpen.version}`} docked artifact={artifact} startVersion={artifactOpen.version}
            canSave={hasAccount} onClose={() => setArtifactOpen(null)}
            onRevise={streamingHere || builtinLocked || studio.guestQuotaExhausted ? undefined : (wish) => void studio.send(revisePrompt(artifact.title, wish), { image: false, web: false, ask: false, scenario: false })} />
        </Suspense>
      ) : null}
      </div>
      {voiceCall ? <Suspense fallback={<div className="fixed inset-0 z-[110] grid items-center bg-bg"><PageLoader /></div>}>
        <VoiceCallDialog
          name={personalAssistantName}
          model={studio.modelLabels[studio.activeProvider.model] || studio.activeProvider.model}
          face={studio.face}
          personaId={personaShop?.activeId}
          userName={user?.displayName || "Вы"}
          userImage={user?.profileImageUrl}
          onTurn={text => studio.send(text, { voice: true, image: false, web: studio.webMode, ask: false, scenario:false })}
          onStop={studio.stop}
          onClose={() => setVoiceCall(false)}
        />
      </Suspense> : null}
      {studio.needAccount ? <AccountGate onClose={studio.dismissAccountGate} /> : null}
      {circle && !studio.needAccount && !signIn ? (
          <aside role="dialog" aria-modal="true" aria-label={ui(lang, "circle")} data-circle className="fixed inset-0 z-40 flex min-w-0 flex-col bg-bg">
            <Suspense fallback={<PageLoader />}>
              <Circle onSearch={focusSearch} onClose={closeCircle} tab={place} onTab={openPlace} theme={studio.theme} onTheme={studio.setTheme} unread={unread} roomId={openRoom} svc={svc} eventId={eventId} />
            </Suspense>
          </aside>
      ) : null}
      {searchOpen && <GlobalSearch key={user?.id ?? ""}
        accountId={hasAccount && !banned ? user?.id ?? null : null}
        chats={studio.searchHistoryReady ? studio.chats : []} close={closeSearch} onPick={pickSearch} />}
      {singer ? <ArtistSheet name={singer} onClose={() => setSinger("")} /> : null}
      <Suspense fallback={null}>
        <CircleInviteLanding canJoin={hasAccount && !banned} onJoined={(room) => pickSearch({ path: `/?place=chat&room=${encodeURIComponent(room)}` })} />
      </Suspense>
      {settingsHeld.current ? (
        <Suspense fallback={null}>
      <SettingsDialog
        chatId={studio.activeChatId}
        open={settings}
        onOpenChange={setSettings}
        displayName={studio.personalAssistantName}
        onDisplayName={studio.setDisplayName}
        nameAccount={hasAccount ? user?.id ?? null : null}
        nameLoading={studio.assistantNameLoading}
        face={studio.face}
        onFace={studio.setFace}
        searchEngine={studio.searchEngine}
        onSearchEngine={studio.setSearchEngine}
        onOpenMcp={() => {
          setSettings(false);
          setMcpOpen(true);
        }}
        prompt={catalogPrompt || builtin?.systemPrompt || ""}
        promptLocked={Boolean(catalogPrompt)}
        promptNote={
          catalogPrompt
            ? fill(ui(lang, "promptLocked"), { name: catalogName || ui(lang, "thisModel") })
            : undefined
        }
        onPrompt={(value) => {
          if (!builtin || catalogPrompt) return;
          studio.updateProvider(builtin.id, { systemPrompt: value });
        }}
        interestsLabel={interests?.topics.length ? interests.topics.map(topicLabel).filter(Boolean).join(", ") : user ? ui(lang, "interestsGeneral") : undefined}
        onEditInterests={
          user
            ? () => {
                setSettings(false);
                setAskInterests(true);
              }
            : undefined
        }
        personas={personaShop?.items.filter((item) => item.owned || item.viaPremium)}
        activePersona={personaShop?.activeId}
        onClear={studio.clearLocal}
      />
        </Suspense>
      ) : null}
      {mcpOpen ? (
        <Suspense fallback={null}>
      <McpDialog
        key={user?.id ?? "signed-out"}
        ownerId={user?.id}
        open={mcpOpen}
        onClose={() => setMcpOpen(false)}
        onBack={() => {
          setMcpOpen(false);
          setSettings(true);
        }}
      />
        </Suspense>
      ) : null}
      <InterestSurvey
        open={askInterests && Boolean(user)}
        initialTopics={interests?.topics ?? []}
        initialTone={interests?.tone || "clear"}
        canDismiss={Boolean(interests?.known)}
        onClose={() => setAskInterests(false)}
        onSaved={(profile) => {
          setInterests(profile);
          setAskInterests(false);
        }}
      />
      <MusicDock />
      <SoundBridge />
      {shareLink ? <ShareSheet key={shareLink.url} url={shareLink.url} copiedOnOpen={shareLink.copied} onClose={() => setShareLink(null)} /> : null}
      {headerMenu ? (
        <HeaderMenu
          onClose={() => setHeaderMenu(false)}
          onShare={() => void shareDialog()}
          onDownload={() => {
            if (activeChat && studio.searchHistoryReady && !streamingHere) exportChat(activeChat, "md", lang);
          }}
          downloadDisabled={!activeChat?.messages.length || !studio.searchHistoryReady || streamingHere}
          onSettings={() => { setHeaderMenu(false); setSettings(true); }}
          onJobs={hasAccount ? () => { setHeaderMenu(false); setJobsOpen(true); } : undefined}
          shareDisabled={studio.messages.length === 0 || streamingHere || sharing}
        />
      ) : null}
      {jobsOpen ? <SheetFrame label={txNow({ ru: "Задания агента", en: "Agent jobs", kk: "Агент тапсырмалары" })} onClose={() => setJobsOpen(false)}>
        <p className="px-1.5 pt-2 text-base font-semibold">{txNow({ ru: "Задания агента", en: "Agent jobs", kk: "Агент тапсырмалары" })}</p>
        <TaskList tasks={jobs.tasks} onOpen={(id) => { setJobsOpen(false); studio.selectChat(id); }} />
      </SheetFrame> : null}
      {keysOpen ? <KeysSheet onClose={() => setKeysOpen(false)} /> : null}
      {signIn && !studio.needAccount ? <SignInSheet onClose={() => setSignIn(false)} /> : null}
      {tour != null ? (
        <AppTour
          index={tour}
          open={Boolean(circle)}
          onIndex={setTour}
          onClose={() => {
            tourFocusPending.current = true;
            setTour(null);
            window.dispatchEvent(new CustomEvent("vv-circle-more", { detail: false }));
            if (circle) closeCircle();
          }}
          onPlace={(tab) => {
            if (tab) openPlace(tab);
            else if (circle) closeCircle();
          }}
        />
      ) : null}
    </div>
  );
}

export function ShareSheet({ url, copiedOnOpen = false, onClose }: { url: string; copiedOnOpen?: boolean; onClose: () => void }) {
  const lang = useLang();
  const tx = useTx();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [copyResult, setCopyResult] = useState<"copied" | "failed" | null>(null);
  const copied = copyResult === "copied" || (copyResult === null && copiedOnOpen);
  useEffect(() => setNode(document.body), []);
  if (!node) return null;
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[75] flex items-center justify-center p-3" role="presentation" onClick={onClose}>
      <div
        className="vv-sheet w-full max-w-md rounded-3xl! p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <BackButton onClick={onClose} label={ui(lang, "close")} />
          <div className="min-w-0 flex-1">
            <Wordmark />
            <h2 id="share-title" className="mt-2 text-base font-medium">
              {ui(lang, "shareTitle")}
            </h2>
            <p className="mt-1 text-sm text-muted">{ui(lang, "shareNote")}</p>
          </div>
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted"
            aria-label={ui(lang, "share")}
            onClick={() => {
              void shareOut({ url, title: ui(lang, "shareTitle") }).then((result) => {
                if (result === "copy") setCopyResult("copied");
              }, () => setCopyResult("failed"));
            }}
          ><Share2 className="size-4" aria-hidden="true" /></button>
          <button
            type="button"
            className="press hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted md:inline-flex"
            aria-label={ui(lang, "close")}
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
        </div>
        <p role="status" className="mt-2 flex min-h-5 items-center gap-1.5 text-xs text-muted">
          {copied ? <><Check className="size-4 shrink-0 text-accent" aria-hidden="true" />{ui(lang, "copied")}</> : null}
          {copyResult === "failed" ? tx({
            ru: "Не удалось скопировать. Выдели ссылку и скопируй вручную.",
            en: "Couldn’t copy. Select the link to copy it manually.",
            kk: "Көшіру мүмкін болмады. Сілтемені таңдап, қолмен көшіріңіз.",
          }) : null}
        </p>
        <input readOnly className="field mt-1 font-mono text-xs" value={url} aria-label={ui(lang, "linkLabel")} onFocus={(event) => event.currentTarget.select()} />
        <div className="share-dialog-actions mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="press inline-flex min-h-11 items-center justify-center rounded-2xl border border-line px-4 py-2 text-center text-sm" onClick={onClose}>
            {ui(lang, "close")}
          </button>
          <button
            type="button"
            className="press inline-flex min-h-11 items-center justify-center rounded-2xl bg-accent px-4 py-2 text-center text-sm font-medium text-accent-fg"
            onClick={() => { void copyText(url, { notify: false }).then((ok) => setCopyResult(ok ? "copied" : "failed")); }}
          >
            {ui(lang, "copyVerb")}
          </button>
        </div>
      </div>
    </div>,
    node,
  );
}

function SoundBridge() {
  useEffect(() => {
    const seen = new WeakSet<Element>();
    // Of all the pop-ups only a failure makes a sound; "Copied" and the like stay silent.
    const scan = () => {
      document.querySelectorAll("[data-sonner-toast][data-type=error]").forEach((node) => {
        if (seen.has(node)) return;
        seen.add(node);
        playSound("fail");
      });
    };
    const offer = () => {
      toast(txNow({ ru: "Включить звук новых сообщений?", en: "Turn on a sound for new messages?", kk: "Жаңа хабарлама дыбысын қосу керек пе?" }), {
        duration: 12_000,
        action: { label: txNow({ ru: "Включить", en: "Turn on", kk: "Қосу" }), onClick: () => { setSoundsEnabled(true); previewNotificationTone(soundPack()); } },
      });
    };
    const obs = new MutationObserver(scan);
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("vvvion-sounds-offer", offer);
    return () => { obs.disconnect(); window.removeEventListener("vvvion-sounds-offer", offer); };
  }, []);
  return null;
}

function composerModelLabel(studio: ReturnType<typeof useStudio>, lang: Lang) {
  const provider = studio.activeProvider;
  if (studio.imageMode) {
    if (provider.kind === "custom") return provider.imageModel || ui(lang, "composerModel");
    const image = studio.imageModels.find((item) => item.name === provider.imageModel) ?? studio.imageModels[0];
    return image?.displayName || image?.name || "Grok Imagine";
  }
  const id = provider.models.includes(provider.model) ? provider.model : provider.models[0];
  return id ? studio.modelLabels[id] || id : ui(lang, "composerModel");
}

function MobileModel({ studio, fieldId = "model-mobile", plain = false, triggerLabel, settings }: {
  studio: ReturnType<typeof useStudio>;
  fieldId?: string;
  plain?: boolean;
  triggerLabel?: string;
  settings?: { badge?: string; desktop?: boolean };
}) {
  const navigate = useNavigate();
  const lang = useLang();
  if (!triggerLabel && studio.imageMode && studio.activeProvider.kind === "custom") {
    const input = (
      <input
        id={fieldId}
        aria-label={ui(lang, "composerModel")}
        className="field"
        value={studio.activeProvider.imageModel ?? ""}
        placeholder="dall-e-3"
        maxLength={120}
        onChange={(event) => studio.updateProvider(studio.activeProvider.id, { imageModel: event.target.value.slice(0, 120) })}
      />
    );
    return settings ? <label className="cs-custom-model"><span className="cs-context-label">{ui(lang, "composerModel")}</span>{input}</label> : input;
  }
  if (!triggerLabel && studio.imageMode) {
    return (
      <ModelMenu
        id={fieldId}
        plain={plain}
        settings={settings}
        value={(studio.imageModels.some((item) => item.name === studio.activeProvider.imageModel) ? studio.activeProvider.imageModel : studio.imageModels[0]?.name) || "grok-imagine-image"}
        options={(studio.imageModels.length ? studio.imageModels : [{ name: "grok-imagine-image", displayName: "Grok Imagine" }]).map((model) => ({
          value: model.name,
          label: model.displayName && model.displayName !== model.name ? model.displayName : model.name,
          icon: "icon" in model && typeof model.icon === "string" ? model.icon : "",
        }))}
        onChange={(value) => studio.updateProvider(studio.activeProvider.id, { imageModel: value })}
      />
    );
  }
  return (
    <ModelMenu
      id={fieldId}
      plain={plain}
      settings={settings}
      value={studio.activeProvider.model}
      triggerLabel={triggerLabel}
      benchmark={studio.activeProvider.kind === "builtin"}
      options={studio.activeProvider.models.map((model) => ({
        value: model,
        label: studio.modelLabels[model] && studio.modelLabels[model] !== model ? studio.modelLabels[model] : model,
        icon: studio.modelIcons[model] || undefined,
        popular: studio.activeProvider.kind === "builtin" && studio.popularModels.includes(model),
        premium: studio.activeProvider.kind === "builtin" && studio.premiumModels.includes(model),
        locked: studio.activeProvider.kind === "builtin" && studio.premiumModels.includes(model) && !studio.premiumActive,
      }))}
      onLocked={() => void navigate({ to: "/", search: { place: "shop", s: "subs" } })}
      onChange={(value) => studio.updateProvider(studio.activeProvider.id, { model: value })}
    />
  );
}

function AccountGate({ onClose }: { onClose: () => void }) {
  const lang = useLang();
  useEffect(() => pushBackLayer(onClose), [onClose]);
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[79]" />
        <Dialog.Content
          className="vv-sheet fixed bottom-0 left-1/2 z-[80] max-h-[90dvh] w-full max-w-md -translate-x-1/2 overflow-y-auto px-4 pt-2 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:px-5"
          onCloseAutoFocus={(event) => {
            const target = document.getElementById("guest-sign-in");
            if (!target) return;
            event.preventDefault();
            target.focus({ preventScroll: true });
          }}
        >
          <Dialog.Title className="sr-only">{ui(lang, "needAccount")}</Dialog.Title>
          <Dialog.Description className="sr-only">{GUEST_READ_ONLY[lang]}</Dialog.Description>
          <div className="flex justify-end">
            <Dialog.Close className="press grid size-11 place-items-center rounded-xl text-muted hover:bg-subtle" aria-label={ui(lang, "close")}>
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <AuthForm locked onComplete={onClose} />
          <Dialog.Close className="press mt-2 min-h-11 w-full rounded-xl border border-line text-sm text-muted hover:bg-subtle">
            {GUEST_DISMISS[lang]}
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function visitSalt(): number {
  try {
    const key = "vvvion.suggest.salt";
    const saved = sessionStorage.getItem(key);
    if (saved && Number(saved)) return Number(saved);
    const next = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    sessionStorage.setItem(key, String(next || 1));
    return next || 1;
  } catch {
    return Math.floor(Date.now() / 86_400_000) || 1;
  }
}

function mixCards<T>(items: readonly T[], salt: number): T[] {
  const list = items.slice();
  let state = salt >>> 0 || 1;
  for (let i = list.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const swap = list[i] as T;
    list[i] = list[j] as T;
    list[j] = swap;
  }
  return list;
}

function EmptyChat({
  onPick,
  onRole,
  onTour,
  disabled,
  suggestions,
  personal,
  name,
  activeRole,
}: {
  onPick: (prompt: string) => void;
  onRole: (id: string) => void;
  onTour: () => void;
  disabled?: boolean;
  suggestions: readonly { title: string; prompt: string }[];
  personal: boolean;
  name: string;
  activeRole: string | null;
}) {
  const lang = useLang();
  const [salt, setSalt] = useState(1);
  const [hour, setHour] = useState(() => new Date().getHours());
  const cards = useMemo(() => mixCards(suggestions, salt).slice(0, 4), [suggestions, salt]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    setSalt(visitSalt());
    const tick = () => setHour(new Date().getHours());
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);
  const part = dayPart(hour);
  const greet = ui(lang, part === "morning" ? "greetMorning" : part === "afternoon" ? "greetAfternoon" : part === "evening" ? "greetEvening" : "greetNight");
  const title = name ? `${greet}, ${name}` : greet;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
      <div className="m-auto flex w-full max-w-xl flex-col items-center py-5 lg:mb-3 lg:max-w-3xl">
        <Mark size={72} />
        {/* The server knows neither the name nor the local hour, and React keeps its text on hydration: draw the line anew. */}
        <h1 key={mounted ? "live" : "server"} className="mt-5 text-center font-serif text-4xl tracking-tight" suppressHydrationWarning>{title}</h1>
        <p className="mt-2 max-w-md text-center text-sm text-pretty text-muted lg:hidden">{ui(lang, "emptyRoles")}</p>
        <p className="mt-2 hidden max-w-xl text-center text-sm text-pretty text-muted lg:block">
          {personal ? ui(lang, "emptyPersonal") : ui(lang, "emptyPlain")}
        </p>
        <div className="mt-8 grid w-full grid-cols-2 gap-2 lg:hidden">
          {FREE_ROLES.map(item => localizePersona(item, lang)).map((item) => {
            const on = activeRole === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                className={`press flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-3xl border px-3 py-3 text-center disabled:opacity-40 ${on ? "border-accent bg-elev shadow-sm" : "border-line bg-elev/90 hover:bg-subtle"}`}
                onClick={() => onRole(item.id)}
              >
                <img src={`/personas/${item.id}-v2.webp`} srcSet={artSrcSet(`/personas/${item.id}-v2.webp`)} sizes="48px" width={48} height={48} decoding="async" alt="" className="size-12 rounded-2xl object-cover" />
                <span className="text-sm font-medium">{item.name}</span>
                <span className="text-[11px] leading-tight text-muted">{item.role}</span>
              </button>
            );
          })}
        </div>
        {suggestions.length === 0 ? (
          <p className="mt-8 hidden text-sm text-faint lg:block">{ui(lang, "gathering")}</p>
        ) : (
          <div className="mt-5 hidden w-full grid-cols-2 gap-3 lg:grid">
            {cards.map((item, index) => (
              <button
                key={`${item.title}-${index}`}
                type="button"
                disabled={disabled}
                className="press flex min-h-28 flex-col items-start rounded-3xl border border-line bg-elev/80 px-4 py-4 text-left hover:border-line-strong hover:bg-elev disabled:opacity-40"
                onClick={() => onPick(item.prompt)}
              >
                <span className="text-[15px] font-medium leading-snug">{item.title}</span>
                <span className="mt-1.5 text-sm leading-relaxed text-muted">{item.prompt}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <button type="button" data-tour-launch className="press inline-flex min-h-11 items-center rounded-xl border border-line bg-elev px-4 text-sm text-fg hover:bg-subtle" onClick={onTour}>
            {ui(lang, "tourStart")}
          </button>
        </div>
      </div>
    </div>
  );
}

function SheetFrame({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => setNode(document.body), []);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  if (!node) return null;
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[75] flex items-end justify-center sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="vv-sheet w-full max-w-md px-3 pt-2"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line-strong sm:hidden" />
        {children}
      </div>
    </div>,
    node,
  );
}

function MenuRow({
  icon,
  label,
  onClick,
  disabled,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-1.5 text-left text-sm enabled:hover:bg-subtle disabled:border-0 disabled:bg-transparent disabled:text-faint"
      onClick={onClick}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle text-muted">{icon}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {trailing}
    </button>
  );
}

function HeaderMenu({
  onClose,
  onShare,
  onDownload,
  downloadDisabled,
  onSettings,
  onJobs,
  shareDisabled,
}: {
  onClose: () => void;
  onShare: () => void;
  onDownload: () => void;
  downloadDisabled: boolean;
  onSettings: () => void;
  onJobs?: () => void;
  shareDisabled: boolean;
}) {
  const lang = useLang();
  const tx = useTx();
  return (
    <SheetFrame label={ui(lang, "more")} onClose={onClose}>
      <div className="mb-1 flex items-center justify-between px-1.5">
        <p className="text-[11px] font-medium tracking-[0.16em] text-faint uppercase">{ui(lang, "more")}</p>
        <button type="button" className="press grid size-11 place-items-center rounded-xl text-muted" aria-label={ui(lang, "close")} onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      <MenuRow icon={<Share2 className="size-4" />} label={ui(lang, "shareDialog")} disabled={shareDisabled} onClick={() => { onClose(); onShare(); }} />
      <MenuRow icon={<Download className="size-4" />} label={ui(lang, "downloadMd")} disabled={downloadDisabled} onClick={() => { onClose(); onDownload(); }} />
      {onJobs ? <MenuRow icon={<Bot className="size-4" />} label={tx({ ru: "Задания агента", en: "Agent jobs", kk: "Агент тапсырмалары" })} onClick={onJobs} /> : null}
      <MenuRow icon={<Settings className="size-4" />} label={tx({ ru: "Настройки ИИ-чата", en: "AI chat settings", kk: "ЖИ чат баптаулары" })} onClick={onSettings} />
      <MenuRow icon={<SlidersHorizontal className="size-4" />} label={tx({ ru: "Настройки системы", en: "System settings", kk: "Жүйе баптаулары" })} onClick={() => { onClose(); openAccountPanel("settings"); }} />
    </SheetFrame>
  );
}

function KeysSheet({ onClose }: { onClose: () => void }) {
  const lang = useLang();
  const mod = modLabel();
  const rows = [
    ["Enter", "Отправить"],
    ["Shift+Enter", "Новая строка"],
    ["Esc", "Стоп или закрыть"],
    [`${mod}+K`, searchLabel(lang)],
    [`${mod}+Shift+O`, "Новый чат"],
    [`${mod}+B`, "История"],
    ["/", "В поле ввода"],
    ["↑", "Править последнее"],
    [`${mod}+Shift+C`, "Копировать ответ"],
    [`${mod}+/`, "Эти клавиши"],
  ];
  return (
    <SheetFrame label="Горячие клавиши" onClose={onClose}>
      <p className="px-2 py-2 text-center text-sm font-medium">Горячие клавиши</p>
      <ul className="flex flex-col">
        {rows.map(([key, label]) => (
          <li key={key} className="flex items-center justify-between gap-3 px-2 py-2 text-sm">
            <span>{label}</span>
            <span className="text-faint">{key}</span>
          </li>
        ))}
      </ul>
    </SheetFrame>
  );
}

function SignInSheet({ onClose }: { onClose: () => void }) {
  const lang = useLang();
  const [qr, setQr] = useState(false);
  const windows = windowsShellFrom(navigator.userAgent, window.VvvionDesktop);
  return (
    <SheetFrame label={ui(lang, "signIn")} onClose={onClose}>
      {qr ? <DesktopQrSignIn onBack={() => setQr(false)} /> : <>
        <AuthForm onComplete={onClose} />
        {windows && <button type="button" className="press mt-2 min-h-11 w-full rounded-xl border border-line text-sm" onClick={() => setQr(true)}>
          Войти по QR-коду
        </button>}
      </>}
    </SheetFrame>
  );
}
