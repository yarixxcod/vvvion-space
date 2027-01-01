import { JUMP_DISTANCE, JumpLatest } from "./jump-latest";
import { VoicePlayer, isVoiceAudio } from "./voice-player";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { AllFiles } from "@/components/yaronetic/all-files";
import { AgentThread } from "@/components/yaronetic/agent-thread";
import { AGENT_ROOM_ID, readAgentProfile } from "@/lib/social/circle-agent";
import {LinkText,LinkPreviews} from "./chat-link";
import { pastedFiles } from "@/lib/clipboard-images";
import { ImageViewer } from "./chat-image";
import { PackSheet } from "./sticker-packs";
import {StickerPicker, StickerImage} from "@/components/yaronetic/sticker-picker";
import {setRoomMessageLike} from "@/lib/social/messenger";
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SourcePicker } from "@/components/yaronetic/source-picker";
import { FileTile } from "@/components/yaronetic/file-tile";
import { PICK_MAX } from "@/lib/pick-files";
import { ProgressRing } from "@/components/yaronetic/progress-ring";
import { sizeLabel, type UploadView } from "@/components/yaronetic/upload-meter";
import * as Popover from "@radix-ui/react-popover";
import { ArrowLeft, ArrowRight, AudioLines, Bell, BellOff, Bookmark, BookOpen, Check, ChevronRight, Clock3, Images, Library, Mic, Newspaper, PanelRight, Paperclip, PenLine, Phone, Pin, Reply, Search, Smile, Sparkles, UserPlus, Users, UsersRound, Video, X } from "lucide-react";
import { RoomFileCard } from "./room-file-card";
import { DigestText, RoomDigest } from "./room-digest";
import { RoomAbout } from "./room-about";
import { AI_NOTE, aiCommand, splitAiNote } from "@/lib/social/circle-desk-core";
import { globalCircleSearch } from "@/lib/social/global-search";
import "./messenger.css";
import { CircleStories, type StoryFriend } from "./circle-stories";
import { InviteFriends } from "./invite-friends";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CircleMessageReactions } from "./circle-message-reactions";
import { CircleRoomSearch } from "./circle-room-search";
import { BackButton } from "@/components/yaronetic/back-button";
import { dial } from "@/lib/calls/client";
import { PersonFace } from "@/components/yaronetic/person-face";
import { toast } from "sonner";
import { LoaderMark, PageLoader } from "@/components/yaronetic/page-loader";
import { playSound } from "@/lib/sounds";
import { cancelAppNotification, startNativeCall } from "@/lib/app-bridge";
import { haptic } from "@/lib/haptic";
import { isNetworkError, loadError } from "@/lib/load-error";
import { useCircleNest } from "@/lib/circle-history";
import { useEdgeBack } from "@/lib/gestures/use-edge-back";
import { ReportDialog } from "@/components/yaronetic/report-dialog";
import { isOwnSticker, isSticker, stickerBody, stickerCode } from "@/lib/stickers";
import {
  createGroup,
  listFriends,
  listRequests,
  listRoomMessages,
  listRoomHistory,
  roomStamp,
  listRooms,
  openDm,
  readRoomFile,
  requestFriend,
  respondFriend,
  searchPeople,
  sendRoomMessage,
  sendFromPlace,
  type FileMeta,
  type FoundPerson,
  type Person,
  type RoomMessage,
  type RoomSummary,
} from "@/lib/social/messenger";
import { FileVideo } from "@/components/yaronetic/fit-video";
import { MusicCard } from "@/components/yaronetic/music-dock";
import { canRecordRound, RoundNote, RoundRecorder } from "@/components/yaronetic/round-note";
import { ScreenClip } from "@/components/yaronetic/screen-clip";
import { getBearerToken } from "@/lib/auth/client";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { rememberJump } from "@/lib/jump";
import { isMusicFile } from "@/lib/music/tags";
import { cardWords, splitChat } from "@/lib/screen/mark";
import { ContactCard, PayCard, PlaceMap } from "@/components/yaronetic/chat-cards";
import { LaterBar, LaterList, TimeSheet, useHoldForLater } from "@/components/yaronetic/later-sheet";
import { changeLater, listLater, putLater } from "@/lib/social/later";
import type { LaterMessage } from "@/lib/social/later-core";
import { readBookCard } from "@/lib/books/shelf";
import { readPostCard } from "@/lib/social/feed";
import { readMegaCard } from "@/lib/social/mega";
import { megaFileUrl } from "@/lib/social/mega-upload";
import { cn } from "@/lib/utils";
import { CIRCLE_MAX_BYTES, circleFilePath, circleSmallPath, dropLaterFile, fetchCircleBlob, isCircleUploadCanceled, uploadCircleFile, uploadLaterFile, type UploadTick } from "@/lib/social/circle-upload";
import { mergeCircleRows, sendCircleBatch, shiftedCircleRows, threadedDraftKey, type CircleUploadBatch } from "@/lib/social/circle-outbox";
import { CircleClearHistory, CircleContacts, CircleGroupActions, CircleMessageActions, type CircleMessageChange } from "./circle-management-ui";
import { forgetImageBlob, rememberImageBlob } from "@/lib/image-download";

import { isRoundNote } from "@/lib/social/round-note";
import { isVoiceCancelGesture, loadHistoryMatch, REPLY_PULL, replyPull, reuseThreadRows, threadDate, threadDay } from "./circle-thread-view";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : "";
      resolve(raw.split(",")[1] || "");
    };
    reader.onerror = () => reject(new Error(txNow({ ru: "Файл не удалось прочитать", en: "Could not read the file", kk: "Файлды оқу мүмкін болмады" })));
    reader.readAsDataURL(blob);
  });
}

function b64Url(b64: string, mime: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  rememberImageBlob(url, blob);
  return url;
}

const fileUrls = new Map<string, string>();

function threadError(error: unknown, fallback: string): string {
  const lang = readUiLang();
  return localizeKnownUiError(error, lang)
    ?? (lang === "ru" && error instanceof Error && error.message ? error.message : fallback);
}

export { useCircleUnread } from "./use-circle-unread";

export function Messenger({ openRoom = null, onThreadOpen }: { openRoom?: string | null; onThreadOpen?: (open: boolean) => void }) {
  const account = useCurrentUserState().user;
  const owner = account?.id;
  return account && owner ? <MessengerSession key={owner} owner={owner} account={{ id: owner, name: account.displayName ?? "", image: account.profileImageUrl }} openRoom={openRoom} onThreadOpen={onThreadOpen} /> : null;
}

function MessengerSession({ owner, account, openRoom, onThreadOpen }: { owner: string; account: StoryFriend; openRoom: string | null; onThreadOpen?: (open: boolean) => void }) {
  const lang = useLang();
  const tx = useTx();
  const openingDm = useRef(false);
  async function openSaved() {
    const known = rooms.find((room) => room.saved);
    if (known) { selectRoom(known.id); return; }
    if (openingDm.current) return;
    openingDm.current = true;
    try {
      const room = await openDm({ data: owner });
      await refreshLists();
      selectRoom(room.id);
    } catch (err) {
      toast.error(threadError(err, txNow({ ru: "Не удалось открыть диалог", en: "Could not open the chat", kk: "Чатты ашу мүмкін болмады" })));
    } finally { openingDm.current = false; }
  }
  const story = useSearch({ strict: false, select: (search) => search.story });
  const navigate = useNavigate();
  const [openingPerson, setOpeningPerson] = useState<string | null>(null);
  const outbox = useRef(new Map<string, UnsentRoomItems>());
  const [loadedRooms, setRooms] = useState<RoomSummary[] | null>(null);
  const rooms = loadedRooms ?? [];
  const [agent, setAgent] = useState<Awaited<ReturnType<typeof readAgentProfile>>>(null);
  const [friends, setFriends] = useState<Person[]>([]);
  const [requests, setRequests] = useState<Person[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ReadonlySet<string>>(() => new Set());
  const requestLocks = useRef(new Set<string>());
  const [pane, setPane] = useState<"chats" | "friends">("chats");
  const [filter, setFilter] = useState<"all" | "personal" | "ai" | "files">("all");
  const [sought, setSought] = useState("");
  const [hits, setHits] = useState<Awaited<ReturnType<typeof globalCircleSearch>>>([]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundPerson[] | null>(null);
  const [roomId, setRoomId] = useState<string | null>(openRoom);
  const [groupOpen, setGroupOpen] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);
  const toSearch = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (story) setRoomId(null);
    else if (openRoom) setRoomId(openRoom);
  }, [openRoom, story]);

  const dismissStory = () => {
    if (story) void navigate({ to: "/", search: (prev) => ({ ...prev, story: undefined }), replace: true });
  };

  useEffect(() => {
    if (!roomId) return;
    cancelAppNotification(`msg:${roomId}`);
    const onVis = () => {
      if (!document.hidden) cancelAppNotification(`msg:${roomId}`);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [roomId]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: Boolean(roomId || groupOpen) }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [roomId, groupOpen]);

  useEffect(() => { onThreadOpen?.(Boolean(roomId)); }, [onThreadOpen, roomId]);
  useEffect(() => () => { onThreadOpen?.(false); }, [onThreadOpen]);

  const listVersion = useRef(0);
  const appliedListVersion = useRef(0);
  const refreshLists = useCallback(async () => {
    const version = ++listVersion.current;
    try {
      const [nextRooms, nextFriends, nextRequests] = await Promise.all([
        listRooms(),
        listFriends(),
        listRequests(),
      ]);
      if (version < appliedListVersion.current) return;
      appliedListVersion.current = version;
      setRooms(nextRooms);
      setFriends(nextFriends);
      setRequests(nextRequests);
      setError(null);
    } catch (err) {
      if (version < appliedListVersion.current) return;
      appliedListVersion.current = version;
      setError(threadError(err, txNow({ ru: "Чаты недоступны", en: "Circle is unavailable", kk: "Круг қолжетімсіз" })));
    }
  }, []);

  useEffect(() => {
    void refreshLists();
    const refreshVisible = () => { if (!document.hidden) void refreshLists(); };
    const timer = window.setInterval(refreshVisible, roomId ? 20_000 : 8000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refreshLists, roomId]);

  useEffect(() => {
    let active = true;
    const loadAgent = () => {
      if (!document.hidden) void readAgentProfile().then((profile) => { if (active) setAgent(profile); }).catch(() => undefined);
    };
    loadAgent();
    const timer = window.setInterval(loadAgent, 30_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const closeRoom = useCallback(() => {
    setRoomId(null);
    void refreshLists();
  }, [refreshLists]);
  useCircleNest(groupOpen, () => setGroupOpen(false));
  useCircleNest(Boolean(roomId), closeRoom);

  useEffect(() => {
    const q = query.trim().replace(/^@/, "");
    let active = true;
    setFound(null);
    setHits([]);
    if (q.length < 2) return;
    const timer = window.setTimeout(() => {
      // Words inside the chats; people are found separately.
      void globalCircleSearch({ data: query.trim().slice(0, 120) }).then((rows) => { if (active) setHits(rows); }).catch(() => undefined);
      void searchPeople({ data: q })
        .then((people) => { if (active) setFound(people); })
        .catch((err) => {
          if (!active) return;
          setFound([]);
          toast.error(threadError(err, txNow({ ru: "Поиск не удался", en: "Search failed", kk: "Іздеу сәтсіз аяқталды" })));
        });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  async function startWith(person: Person) {
    if (openingDm.current) return;
    openingDm.current = true;
    setOpeningPerson(person.id);
    try {
      const room = await openDm({ data: person.id });
      setQuery("");
      setFound(null);
      setPane("chats");
      setRoomId(room.id);
      void refreshLists();
    } catch (err) {
      toast.error(threadError(err, txNow({ ru: "Не удалось открыть диалог", en: "Could not open the chat", kk: "Чатты ашу мүмкін болмады" })));
    } finally {
      openingDm.current = false;
      setOpeningPerson(null);
    }
  }

  async function updateFriend(person: Person, action: "request" | "accept" | "decline") {
    const pending = requestLocks.current;
    if (pending.has(person.id)) return;
    pending.add(person.id);
    setPendingRequests(new Set(pending));
    try {
      if (action === "request") {
        await requestFriend({ data: person.id });
        toast(tx({ ru: "Заявка отправлена", en: "Friend request sent", kk: "Достық сұрауы жіберілді" }));
      } else {
        await respondFriend({ data: { id: person.id, accept: action === "accept" } });
        setRequests((list) => list.filter((request) => request.id !== person.id));
      }
      setFound((current) => current?.map((item) => item.id === person.id
        ? { ...item, relation: action === "request" ? "pending-out" : action === "accept" ? "friend" : "none" }
        : item) ?? null);
      void refreshLists();
    } catch (err) {
      toast.error(threadError(err, tx({ ru: "Не удалось", en: "Could not complete the action", kk: "Әрекет орындалмады" })));
    } finally {
      pending.delete(person.id);
      setPendingRequests(new Set(pending));
    }
  }

  const active = rooms.find((room) => room.id === roomId) ?? null;
  const needle = query.trim().toLowerCase();
  const saved = rooms.find((room) => room.saved) ?? null;
  const shown = rooms.filter((room) => !room.saved
    && (filter === "all" || (filter === "personal" && room.kind === "dm"))
    && (!needle || room.title.toLowerCase().includes(needle) || room.preview.toLowerCase().includes(needle)));
  const words = hits.filter((hit) => hit.snippet && !shown.some((room) => room.id === hit.roomId));
  const savedLabel = tx({ ru: "Избранное", en: "Saved", kk: "Таңдаулы" });
  const searchLabel = tx({ ru: "Найти друга", en: "Find a friend", kk: "Дос табу" });
  const friendsLabel = tx({ ru: "Друзья", en: "Friends", kk: "Достар" });
  const writeLabel = tx({ ru: "Написать", en: "Write", kk: "Жазу" });
  const focusSearch = () => searchInput.current?.focus();
  const closeSearch = () => {
    setQuery("");
    setFound(null);
    setHits([]);
  };
  const selectPane = (next: "chats" | "friends") => {
    if (next === pane) return;
    haptic("selection");
    setPane(next);
  };
  const selectRoom = (id: string) => {
    haptic("selection");
    setRoomId(id);
  };

  return (
    <div className="ms">
      <div className="ms-side" data-away={roomId ? "" : undefined}>
        <header className="ms-top ms-glass">
          <div className="ms-brand">
            <div><h1>{pane === "friends" ? friendsLabel : tx({ ru: "Чаты", en: "Chats", kk: "Чаттар" })}</h1></div>
            <button type="button" className="press ms-icon" aria-pressed={pane === "friends"} onClick={() => selectPane(pane === "friends" ? "chats" : "friends")}
              aria-label={requests.length ? `${friendsLabel}. ${tx({ ru: "Есть заявки", en: "New requests", kk: "Сұраулар бар" })}` : friendsLabel} title={friendsLabel}>
              <Users aria-hidden />{requests.length ? <span className="ms-dotmark" /> : null}
            </button>
            <Popover.Root open={writeOpen} onOpenChange={setWriteOpen}>
              <Popover.Trigger type="button" className="press ms-icon" aria-label={writeLabel} title={writeLabel}><PenLine aria-hidden /></Popover.Trigger>
              <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={8} collisionPadding={10} className="ms-plus" onEscapeKeyDown={(event) => event.stopPropagation()} onCloseAutoFocus={(event) => { if (toSearch.current) { event.preventDefault(); toSearch.current = false; focusSearch(); } }}>
                <button type="button" className="press" onClick={() => { toSearch.current = true; setPane("chats"); setWriteOpen(false); }}><UserPlus aria-hidden />{tx({ ru: "Новый чат", en: "New chat", kk: "Жаңа чат" })}</button>
                <button type="button" className="press" onClick={() => { setWriteOpen(false); setGroupOpen(true); }}><UsersRound aria-hidden />{tx({ ru: "Новая группа", en: "New group", kk: "Жаңа топ" })}</button>
              </Popover.Content></Popover.Portal>
            </Popover.Root>
          </div>
          <div className="ms-find" role="search">
            <Search aria-hidden />
            <input id="circle-people" type="search" ref={searchInput} value={query} maxLength={120} autoComplete="off"
              onChange={(event) => setQuery(event.target.value)}
              aria-label={tx({ ru: "Поиск чатов, сообщений и людей", en: "Search chats, messages and people", kk: "Чаттарды, хабарламаларды және адамдарды іздеу" })}
              placeholder={tx({ ru: "Чаты, сообщения, люди", en: "Chats, messages, people", kk: "Чаттар, хабарламалар, адамдар" })}
              onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); event.stopPropagation(); closeSearch(); } }} />
            {query ? <button type="button" className="press ms-icon" onClick={closeSearch}
              aria-label={tx({ ru: "Очистить поиск", en: "Clear search", kk: "Іздеуді тазалау" })}><X aria-hidden /></button> : null}
          </div>
          <div data-no-swipe>
            <CircleStories friends={friends} accountId={owner} account={account} linkedId={story} onDismissLink={dismissStory}
              onReply={(id) => {
                dismissStory();
                setRoomId(id);
                void refreshLists();
              }} onFriend={(id) => {
              const person = friends.find((friend) => friend.id === id);
              if (person) void startWith(person);
            }} />
          </div>
          {pane === "chats" ? <div className="ms-tabs" role="group" aria-label={tx({ ru: "Какие чаты показать", en: "Which chats to show", kk: "Қай чаттарды көрсету" })}>
            {([["all", tx({ ru: "Все", en: "All", kk: "Бәрі" })], ["personal", tx({ ru: "Личные", en: "Direct", kk: "Жеке" })], ["ai", tx({ ru: "ИИ", en: "AI", kk: "ЖИ" })], ["files", tx({ ru: "Файлы", en: "Files", kk: "Файлдар" })]] as const).map(([id, label]) =>
              <button key={id} type="button" className="press" aria-pressed={filter === id} onClick={() => { haptic("selection"); setFilter(id); }}>{label}</button>)}
          </div> : <div className="h-2.5" />}
        </header>
        <div className="ms-list">
          {error && isNetworkError(error) ? <SectionUnavailable retry={() => void refreshLists()} /> : error ? <p className="px-2 py-2 text-sm text-danger">{loadError(error, txNow({ ru: "Чаты недоступны", en: "Circle is unavailable", kk: "Круг қолжетімсіз" }))}</p> : null}
          {found && (found.length > 0 || (!shown.length && !words.length)) ? (
            <section aria-label={tx({ ru: "Люди", en: "People", kk: "Адамдар" })}>
              <CircleListLabel>{tx({ ru: "Люди", en: "People", kk: "Адамдар" })}</CircleListLabel>
              {found.length === 0 ? (
                <p className="px-2 py-2 text-sm text-muted">{tx({ ru: "Никого не нашли.", en: "No people found.", kk: "Ешкім табылмады." })}</p>
              ) : (
                found.map((person) => (
                  <PersonRow
                    key={person.id}
                    person={person}
                    action={
                      openingPerson === person.id ? tx({ ru: "Открываем…", en: "Opening…", kk: "Ашылуда…" }) : person.relation === "friend"
                        ? tx({ ru: "Написать", en: "Message", kk: "Жазу" })
                        : person.relation === "pending-out"
                          ? tx({ ru: "Ждём", en: "Pending", kk: "Күтілуде" })
                          : person.relation === "pending-in"
                            ? tx({ ru: "Принять", en: "Accept", kk: "Қабылдау" })
                            : tx({ ru: "Добавить", en: "Add", kk: "Қосу" })
                    }
                    disabled={pendingRequests.has(person.id) || person.relation === "pending-out" || (person.relation === "friend" && openingPerson !== null)}
                    onClick={() => {
                      if (person.relation === "friend") void startWith(person);
                      else if (person.relation === "pending-in") void updateFriend(person, "accept");
                      else if (person.relation === "none") void updateFriend(person, "request");
                    }}
                  />
                ))
              )}
            </section>
          ) : null}
          {requests.length > 0 ? (
            <section aria-label={tx({ ru: "Заявки в друзья", en: "Friend requests", kk: "Достық сұраулары" })} className="space-y-1.5">
              <CircleListLabel>{tx({ ru: "Заявки в друзья", en: "Friend requests", kk: "Достық сұраулары" })}</CircleListLabel>
              {requests.map((person) => (
                <div key={person.id} className="flex items-center gap-2 rounded-2xl border border-line bg-bg px-2 py-1">
                  <Avatar name={person.name} image={person.image} userId={person.id} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{person.name}</p>
                  </div>
                  <button
                    type="button"
                    className="press inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg disabled:opacity-40"
                    aria-label={tx({ ru: "Принять", en: "Accept", kk: "Қабылдау" })}
                    disabled={pendingRequests.has(person.id)}
                    onClick={() => void updateFriend(person, "accept")}
                  >
                    <Check className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="press inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted disabled:opacity-40"
                    aria-label={tx({ ru: "Отклонить", en: "Decline", kk: "Қабылдамау" })}
                    disabled={pendingRequests.has(person.id)}
                    onClick={() => void updateFriend(person, "decline")}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ))}
            </section>
          ) : null}
          {words.length && filter !== "files" ? <section aria-label={tx({ ru: "Сообщения", en: "Messages", kk: "Хабарламалар" })}>
            <CircleListLabel>{tx({ ru: "В сообщениях", en: "In messages", kk: "Хабарламаларда" })}</CircleListLabel>
            <ul>{words.map((hit) => <li key={hit.roomId}><button type="button" className="press ms-row" onClick={() => selectRoom(hit.roomId)}>
              <span className="min-w-0 flex-1"><span className="ms-line"><span className="ms-name">{hit.title || savedLabel}</span></span><span className="ms-line"><span className="ms-last">{hit.snippet}</span></span></span>
            </button></li>)}</ul>
          </section> : null}
          {pane === "chats" ? (
            <>
              {filter === "files" ? <AllFiles query={query.trim()} onMessage={(id, message) => { setSought(message); selectRoom(id); }} /> : loadedRooms === null && !error ? <CircleListGhost /> : <>
                {(filter === "all" || filter === "ai") && !needle ? <section aria-label={tx({ ru: "Помощники", en: "Helpers", kk: "Көмекшілер" })}>
                  <h2 className="ms-part"><Pin aria-hidden />{tx({ ru: "Помощники", en: "Helpers", kk: "Көмекшілер" })}</h2>
                  <ul className="ms-card">
                  <li><button type="button" className="press ms-row" onClick={() => void navigate({ to: "/", search: () => ({}) })}>
                    <span className="ms-face"><span className="ms-badge" data-kind="ai"><Sparkles aria-hidden /></span></span>
                    <span className="min-w-0 flex-1"><span className="ms-line"><span className="ms-name">VVVion AI</span><span className="ms-tag">AI</span></span>
                      <span className="ms-line"><span className="ms-last">{tx({ ru: "Спросить, найти, сделать файл", en: "Ask, search, make a file", kk: "Сұрау, іздеу, файл жасау" })}</span></span></span><ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
                  </button></li>
                  <li><button type="button" aria-current={roomId === AGENT_ROOM_ID ? "true" : undefined} className="press ms-row" onClick={() => selectRoom(AGENT_ROOM_ID)}>
                    <span className="ms-face">{agent?.image ? <PersonFace name="VVVion Agent" image={agent.image} size={42} pressable={false} /> : <span className="ms-badge"><Bell aria-hidden /></span>}</span>
                    <span className="min-w-0 flex-1"><span className="ms-line"><span className="ms-name">VVVion Agent</span></span>
                      <span className="ms-line"><span className="ms-last">{tx({ ru: "Уведомления и поддержка", en: "Notifications and support", kk: "Хабарландырулар және қолдау" })}</span></span></span>
                  </button></li>
                  </ul>
                </section> : null}
                {filter === "ai" ? null : <section aria-label={tx({ ru: "Недавние", en: "Recent", kk: "Соңғылары" })}>
                {needle ? null : <h2 className="ms-part">{tx({ ru: "Недавние", en: "Recent", kk: "Соңғылары" })}</h2>}
                <ul className="ms-card">
                {!needle || savedLabel.toLowerCase().includes(needle) || saved?.preview.toLowerCase().includes(needle) ? <li>
                  <button type="button" aria-current={saved && roomId === saved.id ? "true" : undefined} className="press ms-row" onClick={() => void openSaved()}>
                    <span className="ms-face"><span className="ms-badge" data-kind="saved"><Bookmark aria-hidden /></span></span>
                    <span className="min-w-0 flex-1"><span className="ms-line"><span className="ms-name">{savedLabel}</span>{saved ? <time className="ms-when" dateTime={saved.at}>{threadDate(saved.at, lang, "list")}</time> : null}</span>
                      <span className="ms-line"><span className="ms-last">{saved?.at && saved.preview !== "Нет сообщений" ? saved.preview : tx({ ru: "Заметки и файлы для себя", en: "Notes and files for yourself", kk: "Өзіңізге жазбалар мен файлдар" })}</span></span></span>
                  </button></li> : null}
                {shown.map((room) => <li key={room.id}>
                  <button type="button" onClick={() => selectRoom(room.id)} aria-current={room.id === roomId ? "true" : undefined} className="press ms-row" data-unread={room.unread > 0 || undefined}>
                    <span className="ms-face"><PersonFace name={room.title} image={room.image} userId={room.peerId} size={42} pressable={false} />{room.online ? <i /> : null}</span>
                    <span className="min-w-0 flex-1">
                      <span className="ms-line"><span className="ms-name">{room.title}</span>{room.muted ? <BellOff className="size-3.5 shrink-0 text-faint" aria-label={tx({ ru: "Без уведомлений", en: "Muted", kk: "Хабарландырусыз" })} /> : null}{room.pinned ? <Pin className="size-3.5 shrink-0 text-faint" aria-label={tx({ ru: "Закреплён", en: "Pinned", kk: "Бекітілген" })} /> : null}<time className="ms-when" dateTime={room.at}>{threadDate(room.at, lang, "list")}</time></span>
                      <span className="ms-line"><span className="ms-last">{room.mine ? `${tx({ ru: "Вы", en: "You", kk: "Сіз" })}: ${room.preview}` : room.preview}</span>
                        {room.unread > 0 ? <span className="ms-count" aria-hidden="true">{room.unread > 99 ? "99+" : room.unread}</span> : null}</span>
                    </span>
                    {room.online ? <span className="sr-only">{tx({ ru: "В сети", en: "Online", kk: "Желіде" })}</span> : null}
                    {room.unread > 0 ? <span className="sr-only">
                      {tx({ ru: `Непрочитанных: ${room.unread}`, en: `Unread: ${room.unread}`, kk: `Оқылмаған: ${room.unread}` })}
                    </span> : null}
                  </button>
                </li>)}
                </ul></section>}
                {!needle && filter !== "ai" ? <InviteFriends /> : null}
              </>}
              {loadedRooms && !error && !needle && !shown.length && filter !== "ai" && filter !== "files" ? (
                <div className="ms-hint">
                  <strong>{tx({ ru: "Личных чатов пока нет", en: "No chats yet", kk: "Әзірге чат жоқ" })}</strong>
                  <button type="button" className="press ms-textbtn" onClick={focusSearch}>{searchLabel}</button>
                </div>
              ) : null}
            </>
          ) : null}
          {!needle && pane === "friends" ? (
            <section aria-label={friendsLabel} className="space-y-2">
              <div className="flex justify-end">
                <CircleContacts showLabel onChanged={() => void refreshLists()} />
              </div>
              {friends.map((person) => (
                <div key={person.id} className="flex items-center gap-1 rounded-[1.25rem] border border-line bg-bg pr-1">
                  <div className="min-w-0 flex-1">
                    <PersonRow person={person} action={openingPerson === person.id ? tx({ ru: "Открываем…", en: "Opening…", kk: "Ашылуда…" }) : tx({ ru: "Написать", en: "Message", kk: "Жазу" })} disabled={openingPerson !== null} onClick={() => void startWith(person)} />
                  </div>
                  <CircleContacts peerId={person.id} peerName={person.name} onChanged={() => {
                    if (active?.peerId === person.id) closeRoom();
                    else void refreshLists();
                  }} />
                </div>
              ))}
              {friends.length === 0 && loadedRooms && !error ? (
                <div className="rounded-[1.25rem] border border-dashed border-line px-3 py-4 text-center">
                  <p className="text-sm font-medium">{tx({ ru: "Здесь будут ваши друзья", en: "Your friends will appear here", kk: "Достарыңыз осы жерде көрінеді" })}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{tx({ ru: "Найдите человека и отправьте заявку", en: "Find someone and send a request", kk: "Адамды тауып, сұрау жіберіңіз" })}</p>
                </div>
              ) : null}
              <button type="button" className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-line px-3 text-xs font-semibold text-accent hover:bg-subtle" onClick={focusSearch}>
                <UserPlus className="size-4" aria-hidden />{searchLabel}
              </button>
            </section>
          ) : null}
        </div>
      </div>
      <div className="ms-main" data-open={roomId ? "" : undefined}>
        {roomId === AGENT_ROOM_ID ? <AgentThread profile={agent} onProfile={setAgent} onBack={closeRoom} /> : roomId && active && owner ? (
          <Thread
            key={`${owner}:${active.id}`}
            owner={owner}
            outbox={outbox.current}
            room={active}
            canWrite={active.kind === "group" || Boolean(active.saved) || friends.some(friend => friend.id === active.peerId)}
            otherRooms={rooms}
            sought={sought}
            onSought={() => setSought("")}
            onRoomsChanged={() => void refreshLists()}
            onBack={closeRoom}
          />
        ) : roomId ? (
          <div className="flex h-full flex-col">
            <header className="border-b border-line p-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:pt-2">
              <BackButton onClick={closeRoom} label={tx({ ru: "К списку", en: "Back to chats", kk: "Чаттар тізіміне оралу" })} />
            </header>
            {error || loadedRooms ? <SectionUnavailable retry={() => void refreshLists()} /> : <PageLoader fill />}
          </div>
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <div className="w-full max-w-sm">
              <p className="font-serif text-3xl">{tx({ ru: "Напишите другу", en: "Message a friend", kk: "Досыңызға жазыңыз" })}</p>
              <div className="mt-4 grid gap-2">
                <button type="button" className="press h-11 rounded-2xl border border-line bg-elev text-sm font-medium" onClick={() => setGroupOpen(true)}>
                  {tx({ ru: "Новая группа", en: "New group", kk: "Жаңа топ" })}
                </button>
                <button
                  type="button"
                  className="press h-11 rounded-2xl border border-line bg-elev text-sm font-medium"
                  onClick={() => window.dispatchEvent(new CustomEvent("vv-circle-tab", { detail: "bank" }))}
                >
                  {tx({ ru: "Пригласить по ссылке", en: "Invite with a link", kk: "Сілтемемен шақыру" })}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {groupOpen ? (
        <GroupSheet
          friends={friends}
          onClose={() => setGroupOpen(false)}
          onCreated={(id) => {
            setGroupOpen(false);
            setRoomId(id);
            void refreshLists();
          }}
        />
      ) : null}
    </div>
  );
}

function CircleListLabel({ children }: { children: ReactNode }) {
  return <h2 className="ms-label">{children}</h2>;
}

function PersonRow({
  person,
  action,
  disabled,
  onClick,
}: {
  person: { id: string; name: string; image?: string | null; handle?: string | null };
  action: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-2xl px-2 py-1.5">
      <Avatar name={person.name} image={person.image} userId={person.id} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{person.name}</p>
        {person.handle ? <p className="truncate text-xs text-faint">@{person.handle}</p> : null}
      </div>
      <button
        type="button"
        disabled={disabled}
        className="press min-h-11 shrink-0 rounded-xl border border-line px-2 text-xs text-muted hover:bg-subtle disabled:opacity-40"
        onClick={onClick}
      >
        {action}
      </button>
    </div>
  );
}

function Avatar({ name, image, userId, size = 36, live }: { name: string; image?: string | null; userId?: string | null; size?: number; /** A moving photo plays here too. */ live?: boolean }) {
  return <PersonFace name={name} image={image} size={size} userId={userId} live={live} />;
}

type Sending = { localId: string; index: number; uploadId?: string; messageId?: string; resumed: boolean; view: UploadView };
type InlineFile = { name: string; mime: string; data: string };
type UploadRetry = CircleUploadBatch<File>;
type VoiceRetry = { transcript: string; file: InlineFile };
type UnsentRoomItems = { upload: UploadRetry | null; voice: VoiceRetry | null };

const ABOUT_KEY = "vv-circle-about";
function readAbout() { try { return localStorage.getItem(ABOUT_KEY) === "1"; } catch { return false; } }
function saveAbout(open: boolean) { try { localStorage.setItem(ABOUT_KEY, open ? "1" : "0"); } catch { /* The choice lasts until the page closes. */ } }

function readThreadDraft(key: string): string {
  if (typeof window === "undefined") return "";
  try { return sessionStorage.getItem(key)?.slice(0, 4000) ?? ""; } catch { return ""; }
}

function saveThreadDraft(key: string, draft: string) {
  try {
    if (draft) sessionStorage.setItem(key, draft);
    else sessionStorage.removeItem(key);
  } catch { /* Storage may be unavailable in private mode. */ }
}

export function Thread({ room, owner, onBack, outbox, canWrite, otherRooms, onRoomsChanged, sought = "", onSought }: {
  /** A message to show once the chat has loaded. */ sought?: string; onSought?: () => void;
  room: RoomSummary; owner: string; onBack: () => void; outbox: Map<string, UnsentRoomItems>;
  canWrite: boolean; otherRooms: RoomSummary[]; onRoomsChanged: () => void;
}) {
  const tx = useTx();
  const lang = useLang();
  const draftKey = threadedDraftKey(owner, room.id);
  const [messages, setMessages] = useState<RoomMessage[] | null>(null);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [older, setOlder] = useState<RoomMessage[]>([]);
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [searchTarget, setSearchTarget] = useState<string | null>(null);
  const olderBusy = useRef(false);
  const scrollAnchor = useRef<{ height: number; top: number } | null>(null);
  const [draft, setDraftValue] = useState(() => readThreadDraft(draftKey));
  const draftRef = useRef(draft);
  const setDraft = (value: string) => {
    draftRef.current = value;
    saveThreadDraft(draftKey, value);
    setDraftValue(value);
  };
  const [files, setFiles] = useState<File[]>([]);
  const [retryUpload, setUploadState] = useState(() => outbox.get(draftKey)?.upload ?? null);
  const [circle, setCircle] = useState(false);
  const [retryVoice, setVoiceState] = useState(() => outbox.get(draftKey)?.voice ?? null);
  function saveUnsent(change: Partial<UnsentRoomItems>) {
    const next = { upload: null, voice: null, ...outbox.get(draftKey), ...change };
    if (next.upload || next.voice) outbox.set(draftKey, next);
    else outbox.delete(draftKey);
  }
  const setRetryUpload = (item: UploadRetry | null) => { saveUnsent({ upload: item }); setUploadState(item); };
  const setRetryVoice = (item: VoiceRetry | null) => { saveUnsent({ voice: item }); setVoiceState(item); };
  const [reply, setReply] = useState<RoomMessage | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [far, setFar] = useState(false);
  const [gallery, setGallery] = useState<string | null>(null);
  const swipe = useRef<{ pointerId: number; id: string; x: number; y: number; pull: number; node: HTMLElement } | null>(null);
  const [busy, setBusy] = useState(false);
  /** The batch on its way. Its files show their own progress inside the message; only a resumed batch shows it above the field. */
  const [sending, setSending] = useState<Sending | null>(null);
  const sendingRef = useRef(false);
  const [fromCircle, setFromCircle] = useState(false);
  const [stickers, setStickers] = useState(false);
  const [plus, setPlus] = useState(false);
  /** Null: closed. An empty string asks for the digest. */
  const [digest, setDigest] = useState<string | null>(null);
  const [packOf, setPackOf] = useState<string | null>(null);
  const [about, setAbout] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 100rem)").matches && readAbout());
  const openAbout = (open: boolean) => { setAbout(open); if (window.matchMedia("(min-width: 100rem)").matches) saveAbout(open); };
  const [likeBusy,setLikeBusy]=useState<string[]>([]);
  const liking=useRef(new Set<string>());
  const likeEpoch=useRef(0);
  const [reportId, setReportId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textboxRef = useRef<HTMLTextAreaElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  const busyRef = useRef(false);
  const refreshNeeded = useRef(false);
  const acknowledged = useRef(new Map<string, RoomMessage>());
  const fetchEpoch = useRef(0);
  const invalidateReads = useCallback(() => { fetchEpoch.current++; }, []);
  const lastServerPage = useRef<RoomMessage[]>([]);
  const loadedHistory = useRef(false);
  const localUrls = useRef(new Set<string>());
  const heard = useRef<Set<string>>(new Set());
  const primed = useRef(false);
  const edge = useEdgeBack(true, onBack);
  const rendered = useMemo(() => {
    const rows = messages && mergeCircleRows(older, messages);
    if (!rows || !sending || sending.resumed) return rows;
    // The server may show the message before its answer reaches this phone: one message, not two.
    return rows.filter(row => row.id !== sending.messageId && !(row.mine && sending.uploadId && row.files.some(file => file.id === sending.uploadId)));
  }, [older, messages, sending]);
  const loadedSearchIds = useMemo(() => new Set(rendered?.map(row => row.id)), [rendered]);
  const shelfVersion = messages?.filter(row => !row.id.startsWith("local-")).at(-1)?.id ?? "";
  const galleryFiles = useMemo(() => (rendered ?? []).flatMap(row => row.files.filter(file => file.mime.startsWith("image/"))), [rendered]);

  function quote(message: RoomMessage) {
    setReply(message);
    window.requestAnimationFrame(() => textboxRef.current?.focus());
  }

  function scrollToLatest() {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    setWaiting(0);
  }

  useEffect(() => {
    const seen = new Set((messages ?? []).flatMap(message => message.files.map(file => file.id)));
    for (const id of localUrls.current) {
      if (seen.has(id)) continue;
      const url = fileUrls.get(id);
      if (url) { forgetImageBlob(url); URL.revokeObjectURL(url); }
      fileUrls.delete(id);
      localUrls.current.delete(id);
    }
  }, [messages]);

  function optimisticFile(id: string, create: () => string) {
    if (!fileUrls.has(id)) {
      fileUrls.set(id, create());
      localUrls.current.add(id);
    }
  }

  useEffect(() => {
    const urls = localUrls.current;
    return () => {
      invalidateReads();
      uploadAbort.current?.abort();
      for (const id of urls) {
        const url = fileUrls.get(id);
        if (url) { forgetImageBlob(url); URL.revokeObjectURL(url); }
        fileUrls.delete(id);
      }
      urls.clear();
    };
  }, [invalidateReads]);

  async function like(message: RoomMessage) {
    if (liking.current.has(message.id) || message.id.startsWith("local-")) return;
    liking.current.add(message.id);
    likeEpoch.current++;
    setLikeBusy(current => [...current, message.id]);
    const liked = !message.liked;
    function paint(update: (row: RoomMessage) => RoomMessage) {
      const change = (rows: RoomMessage[]) => rows.map(row => row.id === message.id ? update(row) : row);
      setMessages(current => current && change(current));
      setOlder(change);
    }
    paint(row => ({ ...row, liked, likes: Math.max(0, (row.likes || 0) + (liked ? 1 : -1)) }));
    try {
      const next = await setRoomMessageLike({ data: { roomId: room.id, messageId: message.id, liked } });
      paint(row => ({ ...row, ...next }));
    } catch (error) {
      paint(row => ({ ...row, liked: message.liked, likes: message.likes }));
      toast.error(threadError(error, txNow({ ru: "Лайк не сохранился", en: "Could not save the reaction", kk: "Реакция сақталмады" })));
    } finally {
      liking.current.delete(message.id);
      likeEpoch.current++;
      refreshNeeded.current = true;
      setLikeBusy(current => current.filter(id => id !== message.id));
    }
  }

  const pull = useCallback(async () => {
    const epoch = ++fetchEpoch.current;
    const likes = likeEpoch.current;
    const rows = await listRoomMessages({ data: room.id });
    if (epoch !== fetchEpoch.current || likes !== likeEpoch.current) return false;
    if (loadedHistory.current) {
      const shifted = shiftedCircleRows(lastServerPage.current, rows);
      if (shifted.length) setOlder(current => mergeCircleRows(current, shifted));
    }
    lastServerPage.current = rows;
    for (const row of rows) acknowledged.current.delete(row.id);
    refreshNeeded.current = false;
    setLoadFailure(null);
    setMessages((current) => {
      const pending = (current ?? []).filter(item => item.id.startsWith("local-"));
      const previous = new Map(current?.map(message => [message.id, message]));
      const merged = rows.map(row => {
        const old = previous.get(row.id);
        return liking.current.has(row.id) && old ? { ...row, liked: old.liked, likes: old.likes } : row;
      });
      return reuseThreadRows(current, [...merged, ...acknowledged.current.values(), ...pending]);
    });
    return true;
  }, [room.id]);

  async function loadOlder() {
    if (olderBusy.current) return;
    const first = (rendered ?? []).find(message => !message.id.startsWith("local-") && !acknowledged.current.has(message.id));
    if (!first) return;
    olderBusy.current = true;
    setLoadingOlder(true);
    try {
      const { rows, hasMore: more } = await listRoomHistory({ data: { roomId: room.id, before: { id: first.id, createdAt: first.createdAt } } });
      const el = scroller.current;
      scrollAnchor.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
      stick.current = false;
      loadedHistory.current = true;
      setOlder(current => mergeCircleRows(rows, current));
      setHasMore(more);
    } catch (error) {
      toast.error(threadError(error, txNow({ ru: "Не удалось загрузить историю", en: "Could not load message history", kk: "Хабарламалар тарихын жүктеу мүмкін болмады" })));
    } finally {
      olderBusy.current = false;
      setLoadingOlder(false);
    }
  }

  useLayoutEffect(() => {
    const anchor = scrollAnchor.current;
    const el = scroller.current;
    scrollAnchor.current = null;
    if (anchor && el) el.scrollTop = el.scrollHeight - anchor.height + anchor.top;
  }, [older]);

  async function locateMessage(id: string, signal: AbortSignal) {
    if (loadedSearchIds.has(id)) {
      setSearchTarget(id);
      return true;
    }
    const first = (rendered ?? []).find(message => !message.id.startsWith("local-") && !acknowledged.current.has(message.id));
    if (!first || olderBusy.current || hasMore === false || signal.aborted) return false;
    olderBusy.current = true;
    setLoadingOlder(true);
    try {
      const result = await loadHistoryMatch(first, id,
        (before) => listRoomHistory({ data: { roomId: room.id, before } }), signal);
      if (signal.aborted) return false;
      if (result.rows.length) {
        const el = scroller.current;
        if (!result.found) scrollAnchor.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
        stick.current = false;
        loadedHistory.current = true;
        setOlder(current => mergeCircleRows(result.rows, current));
      }
      setHasMore(result.hasMore);
      if (result.found) setSearchTarget(id);
      return result.found;
    } finally {
      olderBusy.current = false;
      setLoadingOlder(false);
    }
  }

  const seeking = useRef(locateMessage);
  seeking.current = locateMessage;
  const foundSought = useRef(onSought);
  foundSought.current = onSought;
  const loadedOnce = messages !== null;
  useEffect(() => {
    if (!sought || !loadedOnce) return;
    void seeking.current(sought, new AbortController().signal).catch(() => false).then(() => foundSought.current?.());
  }, [sought, loadedOnce]);

  useLayoutEffect(() => {
    if (!searchTarget) return;
    const el = scroller.current && Array.from(scroller.current.querySelectorAll<HTMLElement>("[data-circle-message]"))
      .find(row => row.dataset.circleMessage === searchTarget);
    if (el) {
      stick.current = false;
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    }
    setSearchTarget(null);
  }, [searchTarget]);

  function settle(optimistic: RoomMessage, id: string, createdAt = optimistic.createdAt) {
    // An acknowledged send is successful even if the next read fails.
    const sent = { ...optimistic, id, createdAt };
    acknowledged.current.set(id, sent);
    refreshNeeded.current = true;
    setMessages(current => [...(current ?? []).filter(item => item.id !== optimistic.id && item.id !== id), sent]);
  }

  function refreshAfterSend() {
    refreshNeeded.current = true;
    void pull().catch(() => {
      refreshNeeded.current = true;
      toast(txNow({ ru: "Отправлено. Переписка обновится после восстановления связи.", en: "Sent. The chat will refresh when the connection recovers.", kk: "Жіберілді. Байланыс қалпына келгенде чат жаңартылады." }));
    });
  }

  function forgetPending(id: string) {
    setMessages(current => (current ?? []).filter(item => item.id !== id));
  }

  useEffect(() => {
    let dead = false;
    setMessages(null);
    void pull().catch((err) => {
      if (!dead) {
        setLoadFailure(threadError(err, txNow({ ru: "Переписка недоступна", en: "Chat unavailable", kk: "Чат қолжетімсіз" })));
      }
    });
    let source: EventSource | null = null;
    let streamReady = false;
    let dirty = false;
    let seen: string | null = null;
    let checking = false;
    let retry: number | undefined;

    const fallback = () => {
      if (dead || document.hidden || !navigator.onLine || busyRef.current || checking) return;
      checking = true;
      void roomStamp({ data: room.id })
        .then(async ({ stamp }) => {
          if (dead || streamReady || (!refreshNeeded.current && seen !== null && stamp === seen)) return;
          if (await pull()) seen = stamp;
        })
        .catch(() => dead || streamReady ? undefined : pull().catch(() => undefined))
        .finally(() => { checking = false; });
    };

    const flush = () => {
      if (dead || document.hidden || !streamReady || !dirty || checking || busyRef.current) return;
      checking = true;
      dirty = false;
      void pull().then(ok => { if (!ok) dirty = true; })
        .catch(() => { dirty = true; })
        .finally(() => { checking = false; });
    };

    const disconnect = () => {
      if (retry !== undefined) window.clearTimeout(retry);
      retry = undefined;
      source?.close();
      source = null;
      streamReady = false;
    };

    const connect = () => {
      if (dead || document.hidden || !navigator.onLine) { disconnect(); return; }
      if (source || retry !== undefined || typeof EventSource === "undefined" || getBearerToken()) return;
      const next = new EventSource(`/api/circle-stream?room=${encodeURIComponent(room.id)}`);
      source = next;
      const invalidate = () => {
        if (source !== next || dead) return;
        streamReady = true;
        dirty = true;
        flush();
      };
      next.addEventListener("ready", invalidate);
      next.addEventListener("invalidate", invalidate);
      next.onerror = () => {
        if (source !== next || dead) return;
        const needsCatchup = streamReady;
        streamReady = false;
        if (needsCatchup) fallback();
        if (next.readyState === EventSource.CLOSED) {
          disconnect();
          // HTTP auth, capacity, disabled hosts, or a proxy that doesn't stream.
          retry = window.setTimeout(() => { retry = undefined; connect(); }, 60_000);
        }
      };
    };

    const onConnectionChange = () => {
      connect();
      if (!streamReady) fallback();
    };
    connect();
    const timer = window.setInterval(() => {
      if (streamReady) flush();
      else fallback();
    }, 3000);
    document.addEventListener("visibilitychange", onConnectionChange);
    window.addEventListener("online", onConnectionChange);
    window.addEventListener("offline", onConnectionChange);
    return () => {
      dead = true;
      disconnect();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onConnectionChange);
      window.removeEventListener("online", onConnectionChange);
      window.removeEventListener("offline", onConnectionChange);
    };
  }, [pull, room.id]);

  useEffect(() => {
    primed.current = false;
    heard.current = new Set();
  }, [room.id]);

  useEffect(() => {
    if (!messages) return;
    if (!primed.current) {
      for (const item of messages) heard.current.add(item.id);
      primed.current = true;
      return;
    }
    let unseen = 0;
    for (const item of messages) {
      if (heard.current.has(item.id)) continue;
      heard.current.add(item.id);
      if (!item.mine && !item.id.startsWith("local-")) unseen++;
    }
    if (unseen) {
      playSound("message");
      if (!stick.current) setWaiting(current => current + unseen);
    }
  }, [messages]);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages]);
  // Photos and videos open after the list and make it longer: who was at the last message stays there.
  useEffect(() => {
    const el = scroller.current;
    const content = el?.firstElementChild;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const grown = new ResizeObserver(() => { if (stick.current) { el.scrollTop = el.scrollHeight; setFar(false); } });
    grown.observe(content);
    grown.observe(el);
    return () => grown.disconnect();
  }, []);

  function onMessageChanged(change?: CircleMessageChange) {
    if (change) {
      fetchEpoch.current++;
      refreshNeeded.current = true;
      const editedAt = new Date().toISOString();
      const update = (rows: RoomMessage[]) => change.action === "edit"
        ? rows.map(row => row.id === change.id ? { ...row, body: change.body ?? row.body, editedAt } : row)
        : rows.filter(row => row.id !== change.id);
      acknowledged.current.delete(change.id);
      lastServerPage.current = update(lastServerPage.current);
      setOlder(update);
      setMessages(rows => rows && update(rows));
      if (change.action !== "edit") setReply(current => current?.id === change.id ? null : current);
      void pull().catch(() => undefined);
    }
    onRoomsChanged();
  }

  function onHistoryCleared() {
    fetchEpoch.current++;
    refreshNeeded.current = true;
    acknowledged.current.clear();
    lastServerPage.current = [];
    loadedHistory.current = false;
    setOlder([]);
    setHasMore(null);
    setMessages([]);
    setWaiting(0);
    setReply(null);
    void pull().catch(() => undefined);
    onRoomsChanged();
  }

  function onReactions(id: string, reactions: RoomMessage["reactions"]) {
    likeEpoch.current++;
    refreshNeeded.current = true;
    const update = (rows: RoomMessage[]) => rows.map(row => row.id === id ? { ...row, reactions } : row);
    setMessages(rows => rows && update(rows));
    setOlder(update);
  }

  async function onPick(list: FileList | File[] | null) {
    if (!list?.length) return;
    const next:File[] = [];
    for (const file of [...list]) {
      if (next.length + files.length >= PICK_MAX) {
        toast(txNow({ ru: "Не больше 10 файлов", en: "Up to 10 files", kk: "10 файлға дейін" }));
        break;
      }
      if (file.size > CIRCLE_MAX_BYTES) {
        toast.error(txNow({ ru: "Файл больше 200 МБ", en: "File exceeds 200 MB", kk: "Файл 200 МБ-тан үлкен" }));
        continue;
      }
      if (file.size < 1) {
        toast.error(txNow({ ru: "Файл пустой", en: "The file is empty", kk: "Файл бос" }));
        continue;
      }
      next.push(file);
    }
    setFiles(current=>[...current,...next].slice(0,PICK_MAX));
    if (fileRef.current) fileRef.current.value = "";
  }

  const [later, setLater] = useState<LaterMessage[]>([]);
  const [laterOpen, setLaterOpen] = useState(false);
  const [timing, setTiming] = useState(false);
  const askTime = () => {
    if (aiCommand(draft.trim()) !== null || (!draft.trim() && !files.length)) return;
    if (files.length && sendingRef.current) { toast(txNow({ ru: "Предыдущие файлы ещё отправляются.", en: "The previous files are still being sent.", kk: "Алдыңғы файлдар әлі жіберілуде." })); return; }
    setTiming(true);
  };
  const hold = useHoldForLater(askTime);
  const laterRows = later.map((row) => ({ id: row.id, dueAt: row.dueAt, problem: row.problem, fixed: Boolean(stickerCode(row.body)), text: stickerCode(row.body) ? quoted(row.body) : row.body, note: row.files.map((file) => file.name).join(", ") }));

  async function place(source: "book" | "video" | "disk" | "post" | "mega", id: string) {
    if (busyRef.current || !canWrite) return;
    busyRef.current = true;
    setBusy(true);
    setFromCircle(false);
    try {
      await sendFromPlace({ data: { roomId: room.id, source, id } });
      refreshAfterSend();
    } catch (err) {
      toast.error(threadError(err, txNow({ ru: "Не отправилось", en: "Could not send", kk: "Жіберу мүмкін болмады" })));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function sendAttachments(batch: UploadRetry, newBatch: boolean) {
    if (sendingRef.current || !canWrite || batch.index >= batch.files.length) return;
    // Text, stickers and voice notes can go out while a heavy file is still on its way.
    sendingRef.current = true;
    const resumed = Boolean(batch.messageId);
    const pending = batch.files;
    const optimisticId = `local-${crypto.randomUUID()}`;
    const optimistic: RoomMessage = {
      id: optimisticId,
      userId: owner,
      name: tx({ ru: "Вы", en: "You", kk: "Сіз" }),
      image: null,
      body: batch.body,
      ...(newBatch && reply ? { replyTo: { id: reply.id, name: reply.name, body: reply.body } } : {}),
      mine: true,
      createdAt: new Date().toISOString(),
      files: pending.map((file, fileIndex) => {
        const id = `local-file-${optimisticId}-${fileIndex}`;
        optimisticFile(id, () => { const url = URL.createObjectURL(file); rememberImageBlob(url, file); return url; });
        return { id, name: file.name, mime: file.type || "application/octet-stream", size: file.size, blob: true };
      }),
    };
    if (newBatch) {
      setDraft("");
      setFiles([]);
      setReply(null);
    }
    setRetryUpload(null);
    if (!batch.messageId) setMessages(current => [...(current ?? []), optimistic]);
    setStickers(false);
    haptic("medium");
    try {
      const sent = await sendCircleBatch(batch, async (file, checkpoint) => {
        const index = checkpoint.index;
        const ctrl = new AbortController();
        uploadAbort.current = ctrl;
        setSending({ localId: optimisticId, index, messageId: checkpoint.messageId, resumed, view: { name: file.name, file, ratio: 0, loaded: 0, total: file.size } });
        return uploadCircleFile({
          roomId: room.id,
          file,
          body: index === 0 ? batch.body : "",
          messageId: checkpoint.messageId,
          replyToId: checkpoint.replyToId,
          onStart: uploadId => setSending(now => now && { ...now, uploadId }),
          onProgress: tick => setSending(now => now && { ...now, view: { name: file.name, file, idle: false, ...tick } }),
          signal: ctrl.signal,
        });
      });
      if (sent.ok) {
        settle(optimistic, sent.messageId);
        refreshAfterSend();
      } else {
        forgetPending(optimisticId);
        setRetryUpload(sent.retry);
        if (sent.retry.messageId) refreshAfterSend();
        const message = threadError(sent.error, txNow({ ru: "Не удалось отправить", en: "Could not send", kk: "Жіберу мүмкін болмады" }));
        if (isCircleUploadCanceled(sent.error)) toast(txNow({ ru: "Загрузка отменена", en: "Upload canceled", kk: "Жүктеп салу тоқтатылды" }));
        else { haptic("error"); toast.error(message); }
      }
    } finally {
      setSending(null);
      uploadAbort.current = null;
      sendingRef.current = false;
    }
  }

  async function deliver(body: string, sent: InlineFile[], clearDraft: boolean, voice?: InlineFile) {
    if (busyRef.current || !canWrite) {
      if (voice) setRetryVoice({ file: voice, transcript: body });
      return;
    }
    if (!body && sent.length === 0) return;
    busyRef.current = true;
    setBusy(true);
    const optimisticId = `local-${crypto.randomUUID()}`;
    const quote = clearDraft ? reply : null;
    const optimistic: RoomMessage = {
      id: optimisticId,
      userId: owner,
      name: tx({ ru: "Вы", en: "You", kk: "Сіз" }),
      image: null,
      body,
      ...(quote ? { replyTo: { id: quote.id, name: quote.name, body: quote.body } } : {}),
      mine: true,
      createdAt: new Date().toISOString(),
      files: sent.map((file, index) => {
        const id = `local-file-${optimisticId}-${index}`;
        optimisticFile(id, () => b64Url(file.data, file.mime));
        return { id, name: file.name, mime: file.mime, size: Math.round((file.data.length * 3) / 4) };
      }),
    };
    setMessages(current => [...(current ?? []), optimistic]);
    if (clearDraft) { setDraft(""); setFiles([]); setReply(null); }
    if (voice) setRetryVoice(null);
    setStickers(false);
    haptic("medium");
    try {
      const ack = await sendRoomMessage({ data: { roomId: room.id, body, files: sent, ...(quote ? { replyToId: quote.id } : {}) } });
      settle(optimistic, ack.id, ack.createdAt);
      refreshAfterSend();
    } catch (err) {
      forgetPending(optimisticId);
      if (clearDraft && !draftRef.current) {
        setDraft(body);
        setReply(current => current ?? quote);
      }
      if (voice) setRetryVoice({ file: voice, transcript: body });
      haptic("error");
      toast.error(threadError(err, txNow({ ru: "Не удалось отправить", en: "Could not send", kk: "Жіберу мүмкін болмады" })));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const readLater = useCallback(() => listLater({ data: room.id }).then(setLater).catch(() => undefined), [room.id]);
  // Read again when a message appears: it may be the one that has just gone out by itself.
  const lastMine = messages?.filter((message) => message.mine && !message.id.startsWith("local-")).at(-1)?.id;
  useEffect(() => { void readLater(); }, [readLater, lastMine]);

  async function sendLater(dueAt: string) {
    const body = draft.trim(), picked = files, quote = reply;
    const uploads: string[] = [];
    try {
      for (const [index, file] of picked.entries()) {
        const ctrl = new AbortController();
        uploadAbort.current = ctrl;
        const view = (now: UploadTick) => setSending({ localId: "later", index, resumed: true, view: { name: file.name, file, idle: false, ...now } });
        view({ ratio: 0, loaded: 0, total: file.size });
        uploads.push(await uploadLaterFile(room.id, file, view, ctrl.signal));
      }
      await putLater({ data: { roomId: room.id, body, uploads, replyToId: quote?.id ?? null, dueAt } });
      setDraft(""); setFiles([]); setReply(null);
      toast.success(txNow({ ru: "Отправим в это время", en: "It will be sent at that time", kk: "Осы уақытта жібереміз" }));
      void readLater();
    } catch (error) {
      for (const id of uploads) void dropLaterFile(id);
      if (!isCircleUploadCanceled(error)) toast.error(threadError(error, txNow({ ru: "Не удалось отложить", en: "Could not schedule", kk: "Кейінге қалдыру мүмкін болмады" })));
      throw error;
    } finally { setSending(null); uploadAbort.current = null; }
  }

  function call(video: boolean) {
    haptic("medium");
    if (startNativeCall(room.id, video)) return;
    void dial({ id: room.id, peerId: room.peerId ?? "", title: room.title, image: room.image }, video).catch((error: unknown) => toast.error(threadError(error, txNow({ ru: "Звонок не начался", en: "The call did not start", kk: "Қоңырау басталмады" }))));
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = draft.trim();
    const question = files.length ? null : aiCommand(body);
    if (question !== null) { setDraft(""); setDigest(question); return; }
    if (!canWrite || (!body && files.length === 0)) return;
    if (files.length > 0) {
      if (sendingRef.current) { toast(txNow({ ru: "Предыдущие файлы ещё отправляются.", en: "The previous files are still being sent.", kk: "Алдыңғы файлдар әлі жіберілуде." })); return; }
      if (retryUpload) { toast(txNow({ ru: "Сначала повторите или отмените предыдущую загрузку.", en: "Retry or cancel the previous upload first.", kk: "Алдымен алдыңғы жүктеуді қайталаңыз немесе тоқтатыңыз." })); return; }
      void sendAttachments({ body, files, index: 0, replyToId: reply?.id }, true);
    }
    else void deliver(body, [], true);
  }

  return (
    <div className="flex h-full min-h-0 flex-1" {...edge} style={edge.style}>
    <div className="ms-chat relative min-w-0 flex-1">
      <header className="ms-head ms-glass">
        <button type="button" className="press ms-icon ms-back" aria-label={tx({ ru: "К списку", en: "Back to chats", kk: "Чаттар тізіміне оралу" })} onClick={onBack}>
          <ArrowLeft aria-hidden />
        </button>
        <div className="ms-who">
          <span className="ms-face">{room.saved ? <span className="ms-badge" data-kind="saved"><Bookmark aria-hidden /></span> : <Avatar live name={room.title} image={room.image} userId={room.peerId} size={40} />}{room.online ? <i /> : null}</span>
          <span><h2>{room.saved ? tx({ ru: "Избранное", en: "Saved", kk: "Таңдаулы" }) : room.title}</h2>
            <p data-online={room.online || undefined}>{room.saved ? tx({ ru: "Видите только вы", en: "Only you can see it", kk: "Тек сіз көресіз" })
              : room.kind === "group" ? tx({ ru: "Группа", en: "Group", kk: "Топ" })
              : room.online ? tx({ ru: "В сети", en: "Online", kk: "Желіде" }) : tx({ ru: "Личный диалог", en: "Direct message", kk: "Жеке чат" })}</p></span>
          {/* On a phone the name itself opens what the button at the end opens on wider screens. */}
          <button type="button" className="ms-over ms-who-open" aria-expanded={about} onClick={() => openAbout(!about)} aria-label={tx({ ru: "О чате и файлы", en: "Chat info and files", kk: "Чат және файлдар" })} />
        </div>
        {room.kind === "dm" && !room.saved && canWrite ? <>
          <button type="button" className="press ms-icon" onClick={() => call(false)} aria-label={tx({ ru: "Позвонить", en: "Call", kk: "Қоңырау шалу" })} title={tx({ ru: "Позвонить", en: "Call", kk: "Қоңырау шалу" })}><Phone aria-hidden /></button>
          <button type="button" className="press ms-icon ms-film" onClick={() => call(true)} aria-label={tx({ ru: "Видеозвонок", en: "Video call", kk: "Бейнеқоңырау" })} title={tx({ ru: "Видеозвонок", en: "Video call", kk: "Бейнеқоңырау" })}><Video aria-hidden /></button>
        </> : null}
        <button type="button" className="press ms-digest" onClick={() => setDigest("")} aria-label={tx({ ru: "AI-выжимка диалога", en: "AI digest of the chat", kk: "Чаттың AI түйіні" })} title={tx({ ru: "AI-выжимка диалога", en: "AI digest of the chat", kk: "Чаттың AI түйіні" })}>
          <Sparkles aria-hidden /><span>{tx({ ru: "AI-выжимка", en: "AI digest", kk: "AI түйін" })}</span>
        </button>
        <CircleRoomSearch roomId={room.id} loaded={loadedSearchIds} onMessage={locateMessage} />
        <button type="button" className="press ms-icon ms-panel" aria-expanded={about} onClick={() => openAbout(!about)} aria-label={tx({ ru: "О чате и файлы", en: "Chat info and files", kk: "Чат және файлдар" })} title={tx({ ru: "О чате и файлы", en: "Chat info and files", kk: "Чат және файлдар" })}>
          <PanelRight aria-hidden />
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        className="chat-paper ms-feed"
        onScroll={(event) => {
          const el = event.currentTarget;
          // A list that has just become longer is not a person who scrolls up.
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) stick.current = true;
          else if (el.scrollTop < lastTop.current - 1) stick.current = false;
          lastTop.current = el.scrollTop;
          if (stick.current) setWaiting(0);
          setFar(el.scrollHeight - el.scrollTop - el.clientHeight > Math.max(JUMP_DISTANCE, el.clientHeight / 2));
        }}
      >
        <div className="ms-col" data-wait={rendered === null && !loadFailure ? "" : undefined}>
        {((hasMore ?? ((messages?.filter(message => !message.id.startsWith("local-")).length ?? 0) >= 120))) ? (
          <button type="button" className="mx-auto mb-3 block min-h-11 rounded-xl border border-line bg-elev px-4 text-sm text-muted" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : tx({ ru: "Показать более ранние сообщения", en: "Show earlier messages", kk: "Бұрынғы хабарламаларды көрсету" })}
          </button>
        ) : null}
        {rendered === null ? (
          loadFailure ? <SectionUnavailable retry={() => void pull().catch(() => undefined)} /> : <PageLoader fill />
        ) : rendered.length === 0 ? (
          <p className="ms-hint">{room.saved ? tx({ ru: "Пишите сюда заметки и отправляйте файлы: они откроются на всех ваших устройствах.", en: "Write notes and send files here: they open on all your devices.", kk: "Мұнда жазба жазып, файл жіберіңіз: олар барлық құрылғыда ашылады." }) : tx({ ru: "Напишите первое сообщение, отправьте стикер или голосовое.", en: "Send the first message, sticker or voice note.", kk: "Алғашқы хабарламаны, стикерді немесе дауыстық хабарламаны жіберіңіз." })}</p>
        ) : (
          rendered.map((message, index) => {
            const day = threadDay(message.createdAt);
            const showDay = day && (!index || day !== threadDay(rendered[index - 1].createdAt));
            const code = stickerCode(message.body);
            const sticker = code && isSticker(code) ? code : null;
            const voice = message.files.find((file) => (isVoiceAudio(file.name, file.mime) || (file.mime.startsWith("audio/") && !isMusicFile(file.name, file.mime))));
            const rest = message.files.filter((file) => file !== voice);
            const clip = splitChat(message.body);
            const round = message.files.length === 1 && isRoundNote(message.files[0]!.name, message.files[0]!.mime) ? message.files[0]! : null;
            const images = rest.filter((file) => file.mime.startsWith("image/"));
            const others = rest.filter((file) => !file.mime.startsWith("image/"));
            const note = splitAiNote(clip.text);
            const local = message.id.startsWith("local-");
            const way = local && sending?.localId === message.id ? sending : null;
            const upload = (file: FileMeta): UploadState | undefined => {
              if (!way) return undefined;
              const at = message.files.indexOf(file);
              return at < way.index ? undefined : { ratio: at === way.index ? way.view.ratio : 0, idle: at === way.index && way.view.idle, stop: () => uploadAbort.current?.abort() };
            };
            return (
              <Fragment key={message.id}>
              {showDay ? <p className="ms-day"><time dateTime={message.createdAt}>{threadDate(message.createdAt, lang, "divider")}</time></p> : null}
              <article data-circle-message={message.id} tabIndex={-1} className="ms-msg" data-mine={message.mine ? "" : undefined}
                style={canWrite && !local ? { touchAction: "pan-y pinch-zoom" } : undefined}
                onPointerDown={(event) => {
                  if (event.pointerType !== "touch" || !event.isPrimary || !canWrite || local || !(event.target instanceof Element) || event.target.closest("a,button,input,textarea,video,audio,iframe,[data-no-swipe]")) return;
                  swipe.current = { pointerId: event.pointerId, id: message.id, x: event.clientX, y: event.clientY, pull: 0, node: event.currentTarget };
                }}
                onPointerMove={(event) => {
                  const start = swipe.current;
                  if (!start || start.pointerId !== event.pointerId) return;
                  const next = replyPull(event.clientX - start.x, event.clientY - start.y, start.pull !== 0);
                  if (next === null) { swipe.current = null; return; }
                  if (next !== 0 && start.pull === 0) event.currentTarget.setPointerCapture(event.pointerId);
                  if (next <= -REPLY_PULL && start.pull > -REPLY_PULL) haptic("light");
                  if (next !== 0) start.pull = next;
                  start.node.style.setProperty("--pull", `${next}px`);
                  if (next !== 0) start.node.dataset.pull = next <= -REPLY_PULL ? "ready" : "on";
                }}
                onPointerCancel={(event) => { if (swipe.current?.pointerId === event.pointerId) dropPull(swipe); }}
                onPointerUp={(event) => {
                  const start = swipe.current;
                  if (!start || start.pointerId !== event.pointerId) return;
                  const ready = start.node.dataset.pull === "ready";
                  dropPull(swipe);
                  if (ready) quote(message);
                }}>
                <span className="ms-pull" aria-hidden><Reply /></span>
                {message.mine || room.kind !== "group" ? null : <PersonFace name={message.name} image={message.image} size={30} userId={message.userId} />}
                <div className="ms-hold" data-wide={voice || others.length || clip.screen.length ? "" : undefined}>
                  <CircleMessageActions roomId={room.id} message={message} otherRooms={otherRooms}
                    disabled={local} canQuote={canWrite} onChanged={onMessageChanged} onQuote={quote}
                    onReport={!message.mine && !local ? () => setReportId(message.id) : undefined}
                    quiet footer={!local && (message.likes || message.reactions?.length) ? <CircleMessageReactions roomId={room.id} messageId={message.id}
                      counts={message.reactions ?? []} likes={message.likes} liked={message.liked} own={message.mine}
                      canWrite={canWrite} heartPending={likeBusy.includes(message.id)} onHeart={() => void like(message)}
                      onCommit={(reactions) => onReactions(message.id, reactions)} /> : undefined}
                    top={!local && canWrite ? <CircleMessageReactions row roomId={room.id} messageId={message.id}
                      counts={message.reactions ?? []} likes={message.likes} liked={message.liked} own={message.mine}
                      canWrite={canWrite} heartPending={likeBusy.includes(message.id)} onHeart={() => void like(message)}
                      onCommit={(reactions) => onReactions(message.id, reactions)} /> : undefined}
                    body={sticker ? (
                      <div className="max-w-[9.5rem]">
                        {isOwnSticker(sticker) ? <button type="button" className="press block" onClick={() => setPackOf(sticker)}
                          aria-label={tx({ ru: "Стикер. Открыть набор", en: "Sticker. Open the pack", kk: "Стикер. Жинақты ашу" })}><StickerImage code={sticker} /></button> : <StickerImage code={sticker} />}
                        <Meta whenAt={message.createdAt} mine={message.mine && !room.saved} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} />
                      </div>
                    ) : round && !message.replyTo && !clip.text ? (
                      <div className="ms-round">
                        <RoundFile file={round} upload={upload(round)}><Meta whenAt={message.createdAt} mine={message.mine && !room.saved} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} /></RoundFile>
                      </div>
                    ) : (
                      <div className="ms-bubble" data-pad={images.length ? "tight" : voice || others.length ? "card" : undefined}>
                        {!message.mine && room.kind === "group" ? <p className="ms-author">{message.name}</p> : null}
                        {message.replyTo ? (
                          <button type="button" className="ms-quote" onClick={() => { const id = message.replyTo?.id; if (id) void locateMessage(id, new AbortController().signal); }}>
                            <strong>{message.replyTo.name}</strong><span>{quoted(message.replyTo.body) || tx({ ru: "Вложение", en: "Attachment", kk: "Тіркеме" })}</span>
                          </button>
                        ) : null}
                        {note.ai ? <p className="ms-note"><Sparkles className="size-3" aria-hidden />VVVion AI</p> : null}
                        {images.length > 0 ? <PhotoPile files={images} upload={upload} onOpen={(file) => setGallery(file.id)} /> : null}
                        {voice ? <VoiceNote file={voice} /> : null}
                        {note.text ? <div className={cn("ms-text", voice && "mt-2 text-sm", images.length > 0 && "pt-1.5")}>{note.ai ? <DigestText text={note.text} /> : <LinkText text={note.text} chips />}</div> : null}
                        {note.text ? <LinkPreviews text={note.text} single /> : null}
                        {clip.screen.map((id) => (
                          <ScreenClip key={id} id={id} />
                        ))}
                        {clip.books.map((id) => (
                          <BookCard key={id} id={id} />
                        ))}
                        {clip.posts.map((id) => (
                          <PostCard key={id} id={id} />
                        ))}
                        {clip.mega.map((id) => (
                          <MegaCard key={id} id={id} />
                        ))}
                        {clip.pay.map((id) => <PayCard key={id} id={id} author={message.userId} mine={message.mine} />)}
                        {clip.people.map((id) => <ContactCard key={id} id={id} />)}
                        {clip.geo.map((point) => <PlaceMap key={point} point={point} />)}
                        {others.map((file) => (
                          <Attachment key={file.id} file={file} upload={upload(file)} />
                        ))}
                        <Meta whenAt={message.createdAt} edited={Boolean(message.editedAt)} mine={message.mine && !room.saved} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} />
                      </div>
                    )} />
                </div>
              </article>
              </Fragment>
            );
          })
        )}
        </div>
      </div>
      {waiting || far ? <JumpLatest count={waiting} onJump={scrollToLatest} /> : null}
      </div>
      {gallery && galleryFiles.some(file => file.id === gallery) ? <RoomGallery files={galleryFiles} initialId={gallery} onClose={() => setGallery(null)} /> : null}
      {stickers ? (
        <StickerPicker disabled={busy} onClose={()=>setStickers(false)} onPick={(code) => {setStickers(false);void deliver(stickerBody(code), [], false);}}/>
      ) : null}
      <SourcePicker
        open={fromCircle}
        onClose={() => setFromCircle(false)}
        onBook={(id) => void place("book", id)}
        onVideo={(id) => void place("video", id)}
        onDisk={(file) => void place("disk", file.id)}
        onMega={(file) => void place("mega", file.id)}
        onPost={(id) => void place("post", id)}
      />
      {reportId ? <ReportDialog targetType="message" targetId={reportId} onClose={() => setReportId(null)} /> : null}
      {!canWrite ? <p data-circle-thread-composer className="ms-foot ms-glass px-3 py-3 text-sm text-muted">{tx({
        ru: "Отправлять сообщения можно только друзьям. История доступна для чтения.",
        en: "Only friends can send messages here. You can still read the history.",
        kk: "Мұнда тек достар хабарлама жібере алады. Тарихты әлі оқуға болады.",
      })}</p> : <form data-circle-thread-composer className="ms-foot ms-glass" onSubmit={(event) => void submit(event)}><div>
        {reply ? <div className="mb-2 flex items-center gap-2 rounded-xl border-s-2 border-accent bg-elev px-2 text-sm">
          <p className="min-w-0 flex-1 truncate">{tx({ ru: "Ответ", en: "Reply", kk: "Жауап" })} {reply.name}: {quoted(reply.body) || tx({ ru: "Вложение", en: "Attachment", kk: "Тіркеме" })}</p>
          <button type="button" className="grid size-11 place-items-center text-muted" aria-label={tx({ ru: "Не отвечать цитатой", en: "Cancel reply", kk: "Жауаптан бас тарту" })} onClick={() => setReply(null)}><X className="size-4" /></button>
        </div> : null}
        <LaterBar rows={laterRows} onOpen={() => setLaterOpen(true)} />
        {retryUpload ? (
          <div role="status" className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-line p-2 text-sm">
            <span className="min-w-0 flex-1">{retryUpload.messageId
              ? tx({ ru: "Часть файлов отправлена. Остальные можно догрузить.", en: "Some files were sent. You can resume the rest.", kk: "Кейбір файлдар жіберілді. Қалғанын жалғастыра аласыз." })
              : tx({ ru: "Файлы не отправлены.", en: "Files were not sent.", kk: "Файлдар жіберілмеді." })}</span>
            <button type="button" className="min-h-11 px-2 text-accent" onClick={() => void sendAttachments(retryUpload, false)}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
            <button type="button" className="min-h-11 px-2 text-muted" onClick={() => setRetryUpload(null)}>{tx({ ru: "Не отправлять", en: "Discard", kk: "Жібермеу" })}</button>
          </div>
        ) : null}
        {retryVoice ? (
          <div role="status" className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-line p-2 text-sm">
            <span className="min-w-0 flex-1">{tx({ ru: "Голосовое не отправлено. Запись сохранена.", en: "Voice message not sent. The recording is kept.", kk: "Дауыстық хабарлама жіберілмеді. Жазба сақталды." })}</span>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-accent" onClick={() => void deliver(retryVoice.transcript, [retryVoice.file], false, retryVoice.file)}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-muted" onClick={() => setRetryVoice(null)}>{tx({ ru: "Удалить запись", en: "Discard recording", kk: "Жазбаны өшіру" })}</button>
          </div>
        ) : null}
        {sending && (sending.resumed || far) ? <div className="ms-way" role="status">
          <div><p><span>{sending.view.name}</span><span className="ms-mono">{sending.view.idle ? tx({ ru: "Ждёт сеть", en: "No network", kk: "Желі күтуде" }) : `${Math.round(sending.view.ratio * 100)}%`}</span></p>
            <span className="ms-bar"><i style={{ inlineSize: `${Math.max(3, Math.round(sending.view.ratio * 100))}%` }} /></span></div>
          <button type="button" className="press ms-icon" onClick={() => uploadAbort.current?.abort()} aria-label={`${tx({ ru: "Остановить загрузку", en: "Stop the upload", kk: "Жүктеуді тоқтату" })}: ${sending.view.name}`}><X aria-hidden /></button>
        </div> : null}
        {files.length > 0 ? (
          <div className="ft-row mb-1">
            {files.map((file) => <FileTile key={`${file.name}-${file.size}-${file.lastModified}`} name={file.name} size={file.size} file={file}
              onEdit={(next) => setFiles((current) => current.map((item) => item === file ? next : item))}
              onRemove={() => setFiles((current) => current.filter((item) => item !== file))} />)}
          </div>
        ) : null}
        <div className="ms-write">
          <input
            ref={fileRef}
            id="circle-file"
            type="file"
            className="hidden"
            accept="*/*"
            multiple
            onChange={(event) => void onPick(event.target.files)}
          />
          <Popover.Root open={plus} onOpenChange={setPlus}>
            <Popover.Trigger type="button" className="press ms-icon" aria-label={tx({ ru: "Добавить", en: "Add", kk: "Қосу" })}><Paperclip aria-hidden /></Popover.Trigger>
            <Popover.Portal><Popover.Content side="top" align="start" sideOffset={10} collisionPadding={10} className="ms-plus" onEscapeKeyDown={(event) => event.stopPropagation()}>
              <button type="button" className="press" onClick={() => { setPlus(false); fileRef.current?.click(); }}><Images aria-hidden />{tx({ ru: "Фото и файлы", en: "Photos and files", kk: "Фото және файлдар" })}</button>
              <button type="button" className="press" onClick={() => { setPlus(false); setFromCircle(true); }}><Library aria-hidden />{tx({ ru: "Из Диска и Досуга", en: "From Disk and Leisure", kk: "Диск пен Демалыстан" })}</button>
              {draft.trim() || files.length ? <button type="button" className="press" onClick={() => { setPlus(false); askTime(); }}><Clock3 aria-hidden />{tx({ ru: "Отправить позже", en: "Send later", kk: "Кейін жіберу" })}</button> : null}
              <button type="button" className="press" onClick={() => { setPlus(false); setDraft("/ai "); requestAnimationFrame(() => textboxRef.current?.focus()); }}><Sparkles aria-hidden />{tx({ ru: "Спросить ИИ о переписке", en: "Ask AI about the chat", kk: "ЖИ-ден чат туралы сұрау" })}</button>
            </Popover.Content></Popover.Portal>
          </Popover.Root>
          <div className="ms-field">
          <textarea
            ref={textboxRef}
            value={draft}
            rows={1}
            maxLength={4000}
            placeholder={tx({ ru: "Сообщение", en: "Message", kk: "Хабарлама" })}
            onChange={(event) => setDraft(event.target.value)}
            onPaste={event=>{const pasted=pastedFiles(event.clipboardData);if(!pasted.length)return;event.preventDefault();void onPick(pasted);}}

            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const coarse = window.matchMedia("(pointer: coarse)").matches;
              if (event.key === "Enter" && !event.shiftKey && !coarse) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          {!draft && !files.length && canRecordRound() ? <button type="button" className="press ms-icon" aria-label={tx({ ru: "Записать видеосообщение", en: "Record a video message", kk: "Бейнехабар жазу" })} title={tx({ ru: "Видеосообщение", en: "Video message", kk: "Бейнехабар" })} onClick={() => setCircle(true)}>
            <Video aria-hidden />
          </button> : null}
          <button type="button" className="press ms-icon" aria-label={tx({ ru: "Стикеры", en: "Stickers", kk: "Стикерлер" })} aria-pressed={stickers} onClick={() => setStickers((value) => !value)}>
            <Smile aria-hidden />
          </button>
          </div>
          {draft.trim() || files.length > 0 ? (
            <button
              type="submit"
              disabled={busy}
              className="press ms-send"
              {...hold}
              title={tx({ ru: "Удерживайте, чтобы отправить позже", en: "Hold to send later", kk: "Кейін жіберу үшін басып тұрыңыз" })}
              aria-label={tx({ ru: "Отправить", en: "Send", kk: "Жіберу" })}
            >
              <ArrowRight aria-hidden />
            </button>
          ) : (
            <VoiceHold
              disabled={busy || Boolean(retryVoice)}
              onSend={(file, transcript) => void deliver(transcript, [file], false, file)}
            />
          )}
        </div>
      </div></form>}
      {circle ? <RoundRecorder onClose={() => setCircle(false)} onSend={(file) => {
        const batch = { body: "", files: [file], index: 0, replyToId: reply?.id };
        // Another file is still on its way: the circle waits beside it and is not lost.
        if (sendingRef.current) { setRetryUpload(batch); toast(txNow({ ru: "Предыдущие файлы ещё отправляются. Кружок сохранён, нажмите «Повторить».", en: "The previous files are still being sent. The video message is kept, press Retry.", kk: "Алдыңғы файлдар әлі жіберілуде. Бейнехабар сақталды, «Қайталау» басыңыз." })); return; }
        void sendAttachments(batch, true);
      }} /> : null}
      {timing ? <TimeSheet title={tx({ ru: "Отправить позже", en: "Send later", kk: "Кейін жіберу" })} verb={tx({ ru: "Отправить", en: "Send", kk: "Жіберу:" })} onPick={sendLater} onClose={() => setTiming(false)} /> : null}
      {laterOpen ? <LaterList title={tx({ ru: "Отложенные", en: "Scheduled", kk: "Кейінге қалдырылған" })} now={tx({ ru: "Отправить сейчас", en: "Send now", kk: "Қазір жіберу" })} rows={laterRows} onClose={() => setLaterOpen(false)}
        onAct={async (id, act, at) => { try { await changeLater({ data: { id, do: act, dueAt: at } }); } finally { await readLater(); if (act === "now") refreshAfterSend(); } }}
        onText={async (id, body) => { await changeLater({ data: { id, do: "text", body } }); await readLater(); }} /> : null}
      {packOf ? <PackSheet code={packOf} onClose={() => setPackOf(null)} /> : null}
      {digest !== null ? <RoomDigest roomId={room.id} question={digest} canSend={canWrite} onClose={() => setDigest(null)}
        onSend={(text) => void deliver(`${AI_NOTE}\n${text}`.slice(0, 4000), [], false)} /> : null}
    </div>
    {about ? <RoomAbout roomId={room.id} group={room.kind === "group"} saved={Boolean(room.saved)} version={shelfVersion} onClose={() => openAbout(false)}
      onMessage={(id) => locateMessage(id, new AbortController().signal)}>
      {room.kind === "group" ? <CircleGroupActions roomId={room.id} onChanged={onRoomsChanged} onLeave={onBack}
        historyAction={<CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} inline />} />
        : room.peerId ? <CircleContacts showLabel peerId={room.peerId} onChanged={onBack}
          historyAction={<CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} inline />} />
        : <CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} inline />}
    </RoomAbout> : null}
    </div>
  );
}

/** One line of a quoted message, without the marks it is stored with. */
function quoted(body: string) {
  const code = stickerCode(body);
  if (code && isSticker(code)) return txNow({ ru: "Стикер", en: "Sticker", kk: "Стикер" });
  const parts = splitChat(body);
  return splitAiNote(parts.text).text || cardWords(parts);
}

/** One mark: sent. Two marks: read. */
function Ticks({ read }: { read: boolean }) {
  return (
    <svg viewBox="0 0 16 11" aria-hidden="true" data-read={read || undefined}>
      <path d="M1.2 5.6 3.4 7.9 8.2 2.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      {read ? <path d="M5.6 6.2 7.3 7.9 12.1 2.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  );
}

function Meta({ whenAt, mine, read, pending, group, readBy, readerCount, edited }: {
  whenAt: string; mine?: boolean; read?: boolean; pending: boolean;
  group?: boolean; readBy?: number; readerCount?: number; edited?: boolean;
}) {
  const tx = useTx();
  const lang = useLang();
  const label = group && readerCount
    ? read ? tx({ ru: "Прочитано всеми", en: "Read by everyone", kk: "Барлығы оқыды" })
      : tx({ ru: `Прочитали ${readBy ?? 0} из ${readerCount}`, en: `Read by ${readBy ?? 0} of ${readerCount}`, kk: `${readerCount} адамның ${readBy ?? 0} оқыды` })
    : read ? tx({ ru: "Прочитано", en: "Read", kk: "Оқылды" }) : tx({ ru: "Отправлено", en: "Sent", kk: "Жіберілді" });
  return (
    <p className="ms-meta">
      {edited ? <span>{tx({ ru: "изменено", en: "edited", kk: "өңделген" })}</span> : null}
      <time dateTime={whenAt}>{threadDate(whenAt, lang, "message")}</time>
      {mine && !pending ? <span className="inline-flex" role="img" aria-label={label} title={label}><Ticks read={Boolean(read)} /></span> : null}
    </p>
  );
}

const AUTO_ATTACHMENT_BYTES = 12_000_000;

// Keep protected media URLs scoped to their mounted consumer. Cookie sessions can
// stream large media in byte ranges; bearer-only sessions use request headers.
function useRoomFileUrl(file: FileMeta, direct = false, defer = false) {
  const local = file.id.startsWith("local-");
  const cookieStream = file.blob && direct && !local && !getBearerToken();
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [request, setRequest] = useState<{ id: string; attempts: number } | null>(null);
  const requested = request?.id === file.id;
  const url = local ? fileUrls.get(file.id) ?? null : cookieStream ? circleFilePath(file.id) : loaded?.id === file.id ? loaded.url : null;

  useEffect(() => {
    if (local || cookieStream || (defer && !requested)) return;
    let active = true;
    let fetched: string | null = null;
    const ctrl = new AbortController();
    setPending(true);
    setFailed(false);
    const result = file.blob ? fetchCircleBlob(file.id, ctrl.signal) : readRoomFile({ data: file.id }).then(row => b64Url(row.data, row.mime));
    void result.then((next) => {
      fetched = next;
      if (active) setLoaded({ id: file.id, url: next });
      else { forgetImageBlob(next); URL.revokeObjectURL(next); }
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => {
      active = false;
      ctrl.abort();
      if (fetched) { forgetImageBlob(fetched); URL.revokeObjectURL(fetched); }
    };
  }, [file.id, file.blob, local, cookieStream, defer, requested, request?.attempts]);

  return { url, pending, failed, load: () => setRequest(current => ({ id: file.id, attempts: current?.id === file.id ? current.attempts + 1 : 1 })) };
}

function useRoomImage(file: FileMeta): string | null {
  return useRoomFileUrl(file, true).url;
}
/** A light version for places where the photo is small. A session without a cookie has only the whole file. */
const smallOf = (file: FileMeta) => file.blob && !file.id.startsWith("local-") && file.size > 120_000 && !getBearerToken() ? circleSmallPath(file.id) : null;

type UploadState = { ratio: number; idle?: boolean; stop: () => void };

function PhotoPile({ files, upload, onOpen }: { files: FileMeta[]; upload: (file: FileMeta) => UploadState | undefined; onOpen: (file: FileMeta) => void }) {
  return (
    <div className="ms-shots" data-many={files.length > 1 ? "" : undefined}>
      {files.map((file) => <Shot key={file.id} file={file} upload={upload(file)} onOpen={onOpen} />)}
    </div>
  );
}

function RoomGallery({ files, initialId, onClose }: { files: FileMeta[]; initialId: string; onClose: () => void }) {
  const [activeId, setActiveId] = useState(initialId);
  const at = Math.max(0, files.findIndex(file => file.id === activeId));
  const file = files[at];
  if (!file) return null;
  return <RoomGalleryImage key={file.id} file={file} onClose={onClose} navigation={files.length > 1 ? { index: at, total: files.length, previous: () => setActiveId(files[(at + files.length - 1) % files.length].id), next: () => setActiveId(files[(at + 1) % files.length].id) } : undefined} />;
}
function RoomGalleryImage({ file, onClose, navigation }: { file: FileMeta; onClose: () => void; navigation?: { index: number; total: number; previous: () => void; next: () => void } }) {
  const src = useRoomImage(file);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  return <div onTouchStart={event => {
    const start = event.touches[0];
    // Only the fitted photo handles page swipes. Pinch, zoomed photos and controls keep their own gestures.
    touch.current = navigation && event.touches.length === 1 && start && event.target instanceof HTMLImageElement && event.target.classList.contains("object-contain")
      ? { id: start.identifier, x: start.clientX, y: start.clientY } : null;
  }} onTouchCancel={() => { touch.current = null; }} onTouchEnd={event => {
    const start = touch.current;
    touch.current = null;
    const end = start && Array.from(event.changedTouches).find(point => point.identifier === start.id);
    if (!navigation || !start || !end || event.touches.length) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
    if (dx < 0) navigation.next();
    else navigation.previous();
  }}>
    <ImageViewer image={{ src: src || "", name: file.name, small: smallOf(file) ?? undefined }} onClose={onClose} navigation={navigation} />
  </div>;
}

/** Grey rows until the whole list is here: half of a list looks like all of it. */
function CircleListGhost() {
  return <div className="ms-ghosts" role="status" aria-label={txNow({ ru: "Загружаем чаты", en: "Loading chats", kk: "Чаттар жүктелуде" })}>{[0, 1, 2, 3, 4, 5].map((row) => <span key={row}><i /><b><i /><i /></b></span>)}</div>;
}

/** The bubble goes back to its place. */
function dropPull(swipe: { current: { node: HTMLElement } | null }) {
  const node = swipe.current?.node;
  swipe.current = null;
  if (!node) return;
  node.style.removeProperty("--pull");
  delete node.dataset.pull;
}

function Shot({ file, upload, onOpen }: { file: FileMeta; upload?: UploadState; onOpen: (file: FileMeta) => void }) {
  const whole = useRoomImage(file);
  const [plain, setPlain] = useState(false);
  const url = (plain ? null : smallOf(file)) ?? whole;
  if (!url) return <span className="ms-shot grid place-items-center"><LoaderMark /></span>;
  if (upload) return (
    <span className="ms-shot">
      <img src={url} alt={file.name} />
      <i><ProgressRing ratio={upload.ratio} idle={upload.idle} label={file.name} onCancel={upload.stop} /></i>
      <button type="button" className="ms-over" aria-label={`${txNow({ ru: "Остановить загрузку", en: "Stop the upload", kk: "Жүктеуді тоқтату" })}: ${file.name}`} onClick={upload.stop} />
    </span>
  );
  return (
    <button type="button" className="press ms-shot" onClick={() => onOpen(file)}>
      <img src={url} loading="lazy" decoding="async" alt={file.name} onError={() => setPlain(true)} />
    </button>
  );
}

function RoundFile({ file, upload, children }: { file: FileMeta; upload?: UploadState; children?: ReactNode }) {
  const tx = useTx();
  const { url, pending, load } = useRoomFileUrl(file, true, Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));
  if (!url && !pending) return <button type="button" className={chip} onClick={load}><Video className="size-4 shrink-0" />{tx({ ru: "Загрузить видеосообщение", en: "Load the video message", kk: "Бейнехабарды жүктеу" })}</button>;
  return <RoundNote src={url} name={file.name} progress={upload?.ratio} onStop={upload?.stop}>{children}</RoundNote>;
}

function Attachment({ file, upload }: { file: FileMeta; upload?: UploadState }) {
  if (isRoundNote(file.name, file.mime)) return <RoundFile file={file} upload={upload} />;
  return isVoiceAudio(file.name, file.mime) ? <VoiceNote file={file} /> : <FileAttachment file={file} upload={upload} />;
}
const FilePreview = lazy(() => import("./chat-file-preview"));
function FileAttachment({ file, upload }: { file: FileMeta; upload?: UploadState }) {
  const tx = useTx();
  const music = isMusicFile(file.name, file.mime);
  const video = file.mime.startsWith("video/");
  const player = music || video;
  // A document is fetched when someone opens, copies or saves it.
  const { url, pending, failed, load } = useRoomFileUrl(file, player, !player || Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));
  const [shown, setShown] = useState<string | null>(null);
  const whole = useRef<Promise<string> | null>(null);
  useEffect(() => () => { void whole.current?.then((address) => { forgetImageBlob(address); URL.revokeObjectURL(address); }).catch(() => undefined); }, []);
  function address() {
    whole.current ??= (file.blob ? fetchCircleBlob(file.id) : readRoomFile({ data: file.id }).then((row) => b64Url(row.data, row.mime))).catch((error: unknown) => { whole.current = null; throw error; });
    return whole.current;
  }
  const cannot = () => toast.error(txNow({ ru: "Файл не открывается", en: "Could not open the file", kk: "Файлды ашу мүмкін болмады" }));

  async function save() {
    try {
      const link = document.createElement("a");
      link.href = await address();
      link.download = file.name;
      link.click();
    } catch { cannot(); }
  }

  if (upload) return <RoomFileCard file={file} progress={upload.ratio} idle={upload.idle} onStop={upload.stop} onOpen={() => undefined} onSave={save} loadText={address} />;
  if (player) {
    if (url) return music ? <MusicCard name={file.name} src={url} /> : <FileVideo src={url} name={file.name} />;
    return <button type="button" disabled={pending} className={chip} onClick={load}>
      <Paperclip className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{pending ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : failed ? tx({ ru: "Загрузить ещё раз", en: "Retry download", kk: "Қайта жүктеу" }) : tx({ ru: "Загрузить для воспроизведения", en: "Load to play", kk: "Ойнату үшін жүктеу" })} · {file.name}</span>
      <span className="shrink-0 opacity-70">{sizeLabel(file.size)}</span>
    </button>;
  }

  return <>
    <RoomFileCard file={file} onSave={save} loadText={address} onOpen={() => void address().then(setShown, cannot)} />
    {shown ? <Suspense fallback={null}><FilePreview file={{ src: shown, download: shown }} label={file.name} onClose={() => setShown(null)} /></Suspense> : null}
  </>;
}

const chip = "press mt-1.5 flex w-full min-h-11 items-center gap-2.5 rounded-2xl border border-line p-1.5 text-left text-sm";

function BookCard({ id }: { id: string }) {
  const tx = useTx();
  const [card, setCard] = useState<{ title: string; author: string; cover: string } | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    void readBookCard({ data: id })
      .then((row) => {
        if (!dead) setCard(row);
      })
      .catch(() => {
        if (!dead) setCard(null);
      });
    return () => {
      dead = true;
    };
  }, [id]);
  if (card === null) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Книга не открывается", en: "Could not open the book", kk: "Кітапты ашу мүмкін болмады" })}</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Книга…", en: "Loading book…", kk: "Кітап жүктелуде…" })}</p>;
  return (
    <button type="button" className={chip} onClick={() => rememberJump({ book: id })}>
      {card.cover ? <img src={card.cover} alt="" className="size-12 shrink-0 rounded-xl object-cover" /> : (
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-black/10">
          <BookOpen className="size-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{card.title}</span>
        <span className="block truncate text-xs opacity-70">{card.author || tx({ ru: "Читальня", en: "Library", kk: "Оқу залы" })} · {tx({ ru: "Читать", en: "Read", kk: "Оқу" })}</span>
      </span>
    </button>
  );
}

function PostCard({ id }: { id: string }) {
  const tx = useTx();
  const [card, setCard] = useState<{ author: string; body: string } | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    void readPostCard({ data: id })
      .then((row) => {
        if (!dead) setCard(row);
      })
      .catch(() => {
        if (!dead) setCard(null);
      });
    return () => {
      dead = true;
    };
  }, [id]);
  if (card === null) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Запись не открывается", en: "Could not open the post", kk: "Жазбаны ашу мүмкін болмады" })}</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Запись…", en: "Loading post…", kk: "Жазба жүктелуде…" })}</p>;
  return (
    <button type="button" className={chip} onClick={() => rememberJump({ post: id })}>
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-black/10">
        <Newspaper className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{card.body || tx({ ru: "Запись", en: "Post", kk: "Жазба" })}</span>
        <span className="block truncate text-xs opacity-70">{card.author} · {tx({ ru: "Открыть", en: "Open", kk: "Ашу" })}</span>
      </span>
    </button>
  );
}

function MegaCard({ id }: { id: string }) {
  const tx = useTx();
  const [card, setCard] = useState<{ name: string; mime: string; bytes: number } | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    void readMegaCard({ data: id })
      .then((row) => {
        if (!dead) setCard(row);
      })
      .catch(() => {
        if (!dead) setCard(null);
      });
    return () => {
      dead = true;
    };
  }, [id]);
  if (card === null) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Файл не открывается", en: "Could not open the file", kk: "Файлды ашу мүмкін болмады" })}</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Файл…", en: "Loading file…", kk: "Файл жүктелуде…" })}</p>;
  if (isMusicFile(card.name, card.mime)) return <MusicCard name={card.name} src={megaFileUrl(id, "view", true)} />;
  return (
    <FileTile className="mt-1.5" name={card.name} mime={card.mime} size={card.bytes} href={megaFileUrl(id, "file", true)} download={card.name} src={card.mime.startsWith("image/") ? megaFileUrl(id, "view", true) : null} />
  );
}

function VoiceNote({ file }: { file: FileMeta }) {
  const tx = useTx();
  const { url, pending, failed, load } = useRoomFileUrl(file, true, Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));
  return url
    ? <VoicePlayer src={url} name={file.name} bytes={file.size} surface="bubble" download={false} transcriptKey={file.id} />
    : <button type="button" className={chip} onClick={load} disabled={pending}><AudioLines className="size-4 shrink-0" />{pending ? tx({ru:"Загружаю…",en:"Loading…",kk:"Жүктелуде…"}) : failed ? tx({ru:"Повторить загрузку",en:"Retry download",kk:"Қайта жүктеу"}) : tx({ru:"Загрузить голосовое",en:"Load voice note",kk:"Дауыстық хабарламаны жүктеу"})}</button>;
}

function mimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

type VoiceCapture = { stream?: MediaStream; recorder?: MediaRecorder; timer?: number; chunks: Blob[] };

function releaseVoiceCapture(job: VoiceCapture) {
  window.clearInterval(job.timer);
  const rec = job.recorder;
  if (rec) {
    rec.onstop = null;
    rec.onerror = null;
    rec.ondataavailable = null;
    if (rec.state !== "inactive") rec.stop();
  }
  job.stream?.getTracks().forEach(track => track.stop());
}

function VoiceHold({
  disabled,
  onSend,
}: {
  disabled: boolean;
  onSend: (file: { name: string; mime: string; data: string }, transcript: string) => void;
}) {
  const tx = useTx();
  const capture = useRef<VoiceCapture | null>(null);
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const sendGeneration = useRef(0);
  const [phase, setPhase] = useState<"idle" | "permission" | "rec" | "ready" | "work">("idle");
  const [seconds, setSeconds] = useState(0);
  const [recording, setRecording] = useState<Blob | null>(null);

  useEffect(() => () => {
    sendGeneration.current++;
    pointer.current = null;
    const job = capture.current;
    capture.current = null;
    if (job) releaseVoiceCapture(job);
  }, []);

  function discard() {
    sendGeneration.current++;
    pointer.current = null;
    const job = capture.current;
    capture.current = null;
    if (job) releaseVoiceCapture(job);
    setRecording(null);
    setPhase("idle");
    setSeconds(0);
  }

  function stop() {
    pointer.current = null;
    const job = capture.current;
    if (!job) return;
    if (!job.recorder) { discard(); return; }
    window.clearInterval(job.timer);
    if (job.recorder.state !== "inactive") job.recorder.stop();
  }

  async function start() {
    if (disabled || phase !== "idle" || capture.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error(txNow({ ru: "В этом браузере нет микрофона", en: "Microphone is unavailable in this browser", kk: "Бұл браузерде микрофон қолжетімсіз" }));
      return;
    }
    const job: VoiceCapture = { chunks: [] };
    capture.current = job;
    setPhase("permission");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (capture.current === job) {
        discard();
        toast.error(txNow({ ru: "Нет доступа к микрофону", en: "Microphone access denied", kk: "Микрофонға кіруге рұқсат жоқ" }));
      }
      return;
    }
    if (capture.current !== job) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    job.stream = stream;
    try {
      const chosen = mimeType();
      const rec = new MediaRecorder(stream, chosen ? { mimeType: chosen } : undefined);
      job.recorder = rec;
      rec.ondataavailable = (event) => { if (event.data.size) job.chunks.push(event.data); };
      rec.onerror = () => {
        if (capture.current !== job) return;
        discard();
        toast.error(txNow({ ru: "Запись прервалась", en: "Recording was interrupted", kk: "Жазба үзілді" }));
      };
      rec.onstop = () => {
        if (capture.current !== job) return;
        capture.current = null;
        pointer.current = null;
        releaseVoiceCapture(job);
        const blob = new Blob(job.chunks, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 400 || blob.size > 1_200_000) {
          discard();
          toast(txNow(blob.size < 400
            ? { ru: "Запись слишком короткая", en: "Recording is too short", kk: "Жазба тым қысқа" }
            : { ru: "Голосовое больше 1,2 МБ", en: "Voice note exceeds 1.2 MB", kk: "Дауыстық хабарлама 1,2 МБ-тан үлкен" }));
          return;
        }
        setRecording(blob);
        setPhase("ready");
      };
      rec.start();
      setPhase("rec");
      setSeconds(0);
      const started = performance.now();
      job.timer = window.setInterval(() => {
        if (capture.current !== job) return;
        const elapsed = Math.min(59, Math.floor((performance.now() - started) / 1000));
        setSeconds(elapsed);
        if (elapsed >= 59) stop();
      }, 250);
    } catch {
      discard();
      toast.error(txNow({ ru: "Не удалось начать запись", en: "Could not start recording", kk: "Жазуды бастау мүмкін болмады" }));
    }
  }

  async function confirmSend() {
    if (disabled || !recording || phase !== "ready") return;
    const generation = ++sendGeneration.current;
    setPhase("work");
    try {
      const type = recording.type.includes("mp4") ? "audio/mp4" : "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : "webm";
      const data = await blobToBase64(recording);
      if (generation === sendGeneration.current) onSend({ name: `voice.${ext}`, mime: type, data }, "");
    } catch {
      if (generation === sendGeneration.current) {
        setPhase("ready");
        toast.error(txNow({ ru: "Не удалось подготовить запись", en: "Could not prepare the recording", kk: "Жазбаны дайындау мүмкін болмады" }));
      }
      return;
    }
    if (generation === sendGeneration.current) discard();
  }

  if (phase === "work") {
    return <span role="status" className="grid size-11 shrink-0 place-items-center text-xs text-faint">…</span>;
  }
  if (phase === "ready") {
    const send = tx({ ru: "Отправить голосовое", en: "Send voice note", kk: "Дауыстық хабарламаны жіберу" });
    const remove = tx({ ru: "Удалить запись", en: "Discard recording", kk: "Жазбаны жою" });
    return <div className="flex shrink-0 items-center gap-1" onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); discard(); }
    }}>
      <button type="button" className="press ms-icon"
        aria-label={remove} title={remove} onClick={discard}><X className="size-4" aria-hidden /></button>
      <button type="button" className="press ms-send"
        aria-label={send} title={send} disabled={disabled} onClick={() => void confirmSend()}><ArrowRight aria-hidden /></button>
    </div>;
  }

  const hint = phase === "rec"
    ? tx({ ru: `${seconds} с. Отпустите для подтверждения, смахните вверх или влево для отмены.`, en: `${seconds} s. Release to review, swipe up or left to cancel.`, kk: `${seconds} с. Растау үшін босатыңыз, бас тарту үшін жоғары не солға сырғытыңыз.` })
    : tx({ ru: "Удержите для голосового", en: "Hold to record", kk: "Дауыс жазу үшін басып тұрыңыз" });
  return (
    <button
      type="button"
      disabled={disabled}
      className="press ms-send touch-none" data-rec={phase === "rec" ? "" : undefined}
      aria-label={hint}
      title={hint}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || phase !== "idle" || capture.current) return;
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
        void start();
      }}
      onPointerMove={(event) => {
        const from = pointer.current;
        if (from?.id === event.pointerId && isVoiceCancelGesture(event.clientX - from.x, event.clientY - from.y)) discard();
      }}
      onPointerUp={(event) => { if (pointer.current?.id === event.pointerId) stop(); }}
      onPointerCancel={(event) => { if (pointer.current?.id === event.pointerId) discard(); }}
      onLostPointerCapture={(event) => { if (pointer.current?.id === event.pointerId) discard(); }}
      onClick={(event) => {
        if (event.detail !== 0) return;
        if (phase === "idle") void start();
        else stop();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && capture.current) { event.stopPropagation(); discard(); }
      }}
    >
      {phase === "rec" ? <span className="text-xs tabular-nums">{seconds}s</span>
        : phase === "permission" ? <AudioLines className="size-5" aria-hidden /> : <Mic className="size-4" aria-hidden />}
    </button>
  );
}

function GroupSheet({
  friends,
  onClose,
  onCreated,
}: {
  friends: Person[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const tx = useTx();
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const edge = useEdgeBack(true, onClose);

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const room = await createGroup({ data: { title, members: picked } });
      onCreated(room.id);
    } catch (err) {
      toast.error(threadError(err, txNow({ ru: "Не удалось создать группу", en: "Could not create the group", kk: "Топты құру мүмкін болмады" })));
      setBusy(false);
    }
  }

  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-elev" {...edge} style={edge.style}>
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <div className="flex min-w-0 items-center gap-1">
          <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
          <p className="truncate text-sm font-medium">{tx({ ru: "Новая группа", en: "New group", kk: "Жаңа топ" })}</p>
        </div>
        <button type="button" className="press hidden size-11 text-muted md:inline-flex" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}>
          <X className="mx-auto size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={tx({ ru: "Название", en: "Name", kk: "Атауы" })}
          maxLength={48}
          className="field"
        />
        <p className="mt-3 px-1 text-xs text-faint">{tx({ ru: "Кого позвать", en: "Who to invite", kk: "Кімді шақыру керек" })}</p>
        {friends.length === 0 ? (
          <p className="px-1 py-2 text-sm text-muted">{tx({ ru: "Сначала добавьте друзей.", en: "Add friends first.", kk: "Алдымен достарды қосыңыз." })}</p>
        ) : (
          friends.map((person) => {
            const on = picked.includes(person.id);
            return (
              <button
                key={person.id}
                type="button"
                className="press flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-left hover:bg-subtle"
                onClick={() =>
                  setPicked((current) =>
                    current.includes(person.id) ? current.filter((id) => id !== person.id) : [...current, person.id].slice(0, 11),
                  )
                }
              >
                <Avatar name={person.name} image={person.image} userId={person.id} />
                <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                <span className={cn("size-4 rounded-full border", on ? "border-accent bg-accent" : "border-line")} />
              </button>
            );
          })
        )}
      </div>
      <div className="border-t border-line p-3">
        <button
          type="button"
          disabled={busy || !title.trim() || picked.length === 0}
          className="press h-11 w-full rounded-2xl bg-accent text-sm font-medium text-accent-fg disabled:opacity-40"
          onClick={() => void create()}
        >
          {busy ? tx({ ru: "Создаём…", en: "Creating…", kk: "Құрылуда…" }) : tx({ ru: "Создать", en: "Create", kk: "Құру" })}
        </button>
      </div>
    </div>
  );
}
