import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { AgentThread } from "@/components/yaronetic/agent-thread";
import { AGENT_ROOM_ID, readAgentProfile } from "@/lib/social/circle-agent";
import {LinkText,LinkPreviews} from "./chat-link";
import { pastedFiles } from "@/lib/clipboard-images";
import { ChatImage, ImageViewer } from "./chat-image";
import {StickerPicker, StickerImage} from "@/components/yaronetic/sticker-picker";
import {setRoomMessageLike} from "@/lib/social/messenger";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { SourcePicker } from "@/components/yaronetic/source-picker";
import { sizeLabel, UploadMeter, type UploadView } from "@/components/yaronetic/upload-meter";
import { ArrowDown, ArrowLeft, AudioLines, BookOpen, Check, Library, MessageCircle, Mic, Newspaper, Paperclip, Pause, Pin, Search, Send, Smile, UserPlus, Users, UsersRound, X } from "lucide-react";
import { CircleStories, type StoryFriend } from "./circle-stories";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CircleMessageReactions } from "./circle-message-reactions";
import { CircleRoomSearch } from "./circle-room-search";
import { BackButton } from "@/components/yaronetic/back-button";
import { PersonFace } from "@/components/yaronetic/person-face";
import { toast } from "sonner";
import { LoaderMark, PageLoader } from "@/components/yaronetic/page-loader";
import { playSound } from "@/lib/sounds";
import { cancelAppNotification } from "@/lib/app-bridge";
import { haptic } from "@/lib/haptic";
import { isNetworkError, loadError } from "@/lib/load-error";
import { useCircleNest } from "@/lib/circle-history";
import { useEdgeBack } from "@/lib/gestures/use-edge-back";
import { ReportDialog } from "@/components/yaronetic/report-dialog";
import { isKnownSticker, stickerBody, stickerCode } from "@/lib/stickers";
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
import { ScreenClip } from "@/components/yaronetic/screen-clip";
import { HoldHint } from "@/components/yaronetic/hold-hint";
import { getBearerToken } from "@/lib/auth/client";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { rememberJump } from "@/lib/jump";
import { isMusicFile } from "@/lib/music/tags";
import { splitChat } from "@/lib/screen/mark";
import { readBookCard } from "@/lib/books/shelf";
import { readPostCard } from "@/lib/social/feed";
import { readMegaCard } from "@/lib/social/mega";
import { megaFileUrl } from "@/lib/social/mega-upload";
import { cn } from "@/lib/utils";
import { CIRCLE_MAX_BYTES, circleFilePath, fetchCircleBlob, isCircleUploadCanceled, uploadCircleFile } from "@/lib/social/circle-upload";
import { mergeCircleRows, sendCircleBatch, shiftedCircleRows, threadedDraftKey, type CircleUploadBatch } from "@/lib/social/circle-outbox";
import { CircleClearHistory, CircleContacts, CircleGroupActions, CircleMessageActions, type CircleMessageChange } from "./circle-management-ui";
import { forgetImageBlob, rememberImageBlob } from "@/lib/image-download";

import { isSwipeReply, isVoiceCancelGesture, loadHistoryMatch, reuseThreadRows, threadDate, threadDay } from "./circle-thread-view";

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
  const story = useSearch({ from: "/", select: (search) => search.story });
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
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundPerson[] | null>(null);
  const [roomId, setRoomId] = useState<string | null>(openRoom);
  const [groupOpen, setGroupOpen] = useState(false);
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
      setError(threadError(err, txNow({ ru: "Круг недоступен", en: "Circle is unavailable", kk: "Круг қолжетімсіз" })));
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
    if (q.length < 2) return;
    const timer = window.setTimeout(() => {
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
      setSearchOpen(false);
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
  const personal = rooms.filter((room) => room.kind === "dm");
  const groups = rooms.filter((room) => room.kind === "group");
  const searchLabel = tx({ ru: "Найти друга", en: "Find a friend", kk: "Дос табу" });
  const roomsLabel = tx({ ru: "Диалоги", en: "Chats", kk: "Чаттар" });
  const friendsLabel = tx({ ru: "Друзья", en: "Friends", kk: "Достар" });
  const focusSearch = () => {
    setSearchOpen(true);
    if (searchOpen) searchInput.current?.focus();
  };
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
    setFound(null);
    searchButton.current?.focus();
  };
  useEffect(() => { if (searchOpen) searchInput.current?.focus(); }, [searchOpen]);
  const selectPane = (next: "chats" | "friends") => {
    if (next === pane) return;
    haptic("selection");
    setPane(next);
    setSearchOpen(false);
    setQuery("");
    setFound(null);
  };
  const selectRoom = (id: string) => {
    haptic("selection");
    setRoomId(id);
  };

  return (
    <div className="relative flex h-full min-h-0">
      <div className={cn("flex min-h-0 w-full flex-col lg:w-[20rem] lg:shrink-0 lg:border-r lg:border-line xl:w-[23rem]", roomId && "hidden lg:flex")}>
        <header className="shrink-0 border-b border-line bg-elev">
          <div className="flex items-center gap-1.5 px-3 pt-3">
            <div role="group" aria-label={tx({ ru: "Вкладки чата", en: "Chat views", kk: "Чат қойындылары" })} className="grid min-w-0 flex-1 grid-cols-2 gap-0.5 rounded-2xl border border-line bg-bg p-0.5">
              {([{ id: "chats", label: roomsLabel, count: rooms.length + 1 }, { id: "friends", label: friendsLabel, count: friends.length }] as const).map(({ id, label, count }) => (
                <button key={id} type="button" aria-pressed={pane === id} onClick={() => selectPane(id)}
                  className={cn("press flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-[0.85rem] px-1 text-[13px] font-medium", pane === id ? "bg-subtle text-fg shadow-sm" : "text-muted hover:text-fg")}>
                  <span className="truncate">{label}</span>
                  <span aria-hidden="true" className="shrink-0 text-[10px] tabular-nums text-muted">· {count > 99 ? "99+" : count}</span>
                  <span className="sr-only">: {count}</span>
                </button>
              ))}
            </div>
            <button ref={searchButton} type="button" className={circleIcon} aria-label={searchLabel} title={searchLabel} aria-expanded={searchOpen} onClick={() => searchOpen ? closeSearch() : focusSearch()}>
              <Search className="size-4" aria-hidden />
            </button>
            <button type="button" className={circleIcon}
              aria-label={tx({ ru: "Новая группа", en: "New group", kk: "Жаңа топ" })}
              title={tx({ ru: "Новая группа", en: "New group", kk: "Жаңа топ" })}
              onClick={() => setGroupOpen(true)}>
              <UsersRound className="size-4" aria-hidden />
            </button>
          </div>
          {searchOpen ? (
            <div className="flex gap-1.5 px-3 pt-2 pb-0.5">
              <input
                id="circle-people" ref={searchInput} value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={searchLabel}
                placeholder={tx({ ru: "Имя, @ник или почта", en: "Name, @handle or email", kk: "Аты, @лақап аты немесе пошта" })}
                className="field min-w-0 flex-1"
                onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSearch(); } }}
              />
              <button type="button" className={circleIcon}
                aria-label={tx({ ru: "Закрыть поиск", en: "Close search", kk: "Іздеуді жабу" })}
                onClick={closeSearch}><X className="size-4" aria-hidden /></button>
            </div>
          ) : null}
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
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-3">
          {error && isNetworkError(error) ? <SectionUnavailable retry={() => void refreshLists()} /> : error ? <p className="px-2 py-2 text-sm text-danger">{loadError(error, txNow({ ru: "Круг недоступен", en: "Circle is unavailable", kk: "Круг қолжетімсіз" }))}</p> : null}
          {found ? (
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
          {!found && pane === "chats" ? (
            <>
              <section className="space-y-2" aria-label={tx({ ru: "Закреплено", en: "Pinned", kk: "Бекітілген" })}>
                <CircleListLabel><Pin className="size-3.5" aria-hidden />{tx({ ru: "Закреплено", en: "Pinned", kk: "Бекітілген" })}</CircleListLabel>
                <button type="button" aria-current={roomId === AGENT_ROOM_ID ? "true" : undefined}
                  className={cn("press flex min-h-16 w-full items-center gap-2.5 rounded-[1.25rem] border border-line bg-bg px-2.5 py-2 text-start hover:bg-subtle", roomId === AGENT_ROOM_ID && "border-accent/50 bg-accent/10")}
                  onClick={() => selectRoom(AGENT_ROOM_ID)}>
                  <span className="grid size-11 shrink-0 place-items-center rounded-full border border-accent/65 bg-accent/12 text-sm font-semibold text-accent" aria-hidden="true">
                    {agent?.image ? <PersonFace name="VVVion Agent" image={agent.image} size={39} pressable={false} /> : "AI"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">VVVion Agent</span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      {tx({ ru: "Объявления и уведомления", en: "Announcements and notifications", kk: "Хабарландырулар мен ескертулер" })}
                    </span>
                  </span>
                  <span className="max-w-[7rem] shrink-0 truncate rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-semibold text-accent">
                    {tx({ ru: "Система", en: "System", kk: "Жүйе" })}
                  </span>
                </button>
              </section>
              {([[personal, tx({ ru: "Личные чаты", en: "Direct chats", kk: "Жеке чаттар" })], [groups, tx({ ru: "Группы", en: "Groups", kk: "Топтар" })]] as const).map(([list, label]) => (
                list.length > 0 ? <section className="space-y-2" aria-label={label} key={label}>
                  <CircleListLabel>{label}</CircleListLabel>
                  <ul className="space-y-1.5">
                    {list.map((room) => (
                      <li key={room.id}>
                        <button type="button" onClick={() => selectRoom(room.id)} aria-current={room.id === roomId ? "true" : undefined}
                          className={cn("press flex min-h-16 w-full items-center gap-2.5 rounded-[1.25rem] border border-line bg-bg px-2.5 py-2 text-start hover:bg-subtle",
                            room.id === roomId ? "border-accent/55 bg-accent/10" : room.unread > 0 && "border-accent/35 bg-accent/6")}>
                          <span className="shrink-0"><PersonFace name={room.title} image={room.image} userId={room.peerId} size={40} pressable={false} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-1.5">
                              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{room.title}</span>
                              <span className="shrink-0 text-[11px] text-muted">{threadDate(room.at, lang, "list")}</span>
                            </span>
                            <span className="mt-0.5 flex min-w-0 items-center gap-2">
                              <span className="flex-1 truncate text-xs text-muted">{room.preview}</span>
                              {room.unread > 0 ? <span className="size-2 shrink-0 rounded-full bg-accent" aria-hidden="true" /> : null}
                            </span>
                          </span>
                          {room.unread > 0 ? <span className="sr-only">
                            {tx({ ru: `Непрочитанных: ${room.unread}`, en: `Unread: ${room.unread}`, kk: `Оқылмаған: ${room.unread}` })}
                          </span> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section> : null
              ))}
              {rooms.length === 0 && loadedRooms && !error ? (
                <div className="rounded-[1.25rem] border border-dashed border-line px-3 py-4 text-center">
                  <MessageCircle className="mx-auto mb-1.5 size-5 text-muted" aria-hidden />
                  <p className="text-sm font-medium">{tx({ ru: "Личных чатов пока нет", en: "No chats yet", kk: "Әзірге чат жоқ" })}</p>
                  <button type="button" className="press mt-1 min-h-11 rounded-xl px-2 text-xs font-semibold text-accent" onClick={focusSearch}>{searchLabel}</button>
                </div>
              ) : null}
            </>
          ) : null}
          {!found && pane === "friends" ? (
            <section aria-label={friendsLabel} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <CircleListLabel><Users className="size-3.5" aria-hidden />{friendsLabel}</CircleListLabel>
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
      <div className={cn("min-h-0 min-w-0 flex-1 flex-col", roomId ? "flex" : "hidden lg:flex")}>
        {roomId === AGENT_ROOM_ID ? <AgentThread profile={agent} onProfile={setAgent} onBack={closeRoom} /> : roomId && active && owner ? (
          <Thread
            key={`${owner}:${active.id}`}
            owner={owner}
            outbox={outbox.current}
            room={active}
            canWrite={active.kind === "group" || friends.some(friend => friend.id === active.peerId)}
            otherRooms={rooms}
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

const circleIcon = "press inline-grid size-11 shrink-0 place-items-center rounded-2xl border border-line text-muted hover:bg-subtle";

function CircleListLabel({ children }: { children: ReactNode }) {
  return <h2 className="flex items-center gap-1.5 px-0.5 text-[10px] font-semibold tracking-[0.15em] text-muted uppercase">{children}</h2>;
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

function Avatar({ name, image, userId, size = 36 }: { name: string; image?: string | null; userId?: string | null; size?: number }) {
  return <PersonFace name={name} image={image} size={size} userId={userId} />;
}

type InlineFile = { name: string; mime: string; data: string };
type UploadRetry = CircleUploadBatch<File>;
type VoiceRetry = { transcript: string; file: InlineFile };
type UnsentRoomItems = { upload: UploadRetry | null; voice: VoiceRetry | null };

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

export function Thread({ room, owner, onBack, outbox, canWrite, otherRooms, onRoomsChanged }: {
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
  const [gallery, setGallery] = useState<string | null>(null);
  const swipe = useRef<{ pointerId: number; id: string; x: number; y: number; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<UploadView | null>(null);
  const [attachmentMenu,setAttachmentMenu]=useState(false);
  const [fromCircle, setFromCircle] = useState(false);
  const [stickers, setStickers] = useState(false);
  const [likeBusy,setLikeBusy]=useState<string[]>([]);
  const liking=useRef(new Set<string>());
  const likeEpoch=useRef(0);
  const [reportId, setReportId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textboxRef = useRef<HTMLTextAreaElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const stick = useRef(true);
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
  const rendered = useMemo(() => messages && mergeCircleRows(older, messages), [older, messages]);
  const loadedSearchIds = useMemo(() => new Set(rendered?.map(row => row.id)), [rendered]);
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

  async function onPick(list: FileList | File[] | null) {
    if (!list?.length) return;
    if (busyRef.current) return;
    const next:File[] = [];
    for (const file of [...list]) {
      if (next.length + files.length >= 8) {
        toast(txNow({ ru: "Не больше 8 файлов", en: "Up to 8 files", kk: "8 файлға дейін" }));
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
    setFiles(current=>[...current,...next].slice(0,8));
    if (fileRef.current) fileRef.current.value = "";
  }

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
    if (busyRef.current || !canWrite || batch.index >= batch.files.length) return;
    busyRef.current = true;
    setBusy(true);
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
        optimisticFile(id, () => URL.createObjectURL(file));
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
        const name = pending.length > 1 ? `${file.name} · ${index + 1}/${pending.length}` : file.name;
        const ctrl = new AbortController();
        uploadAbort.current = ctrl;
        setProgress({ name, ratio: 0, loaded: 0, total: file.size, speed: 0 });
        return uploadCircleFile({
          roomId: room.id,
          file,
          body: index === 0 ? batch.body : "",
          messageId: checkpoint.messageId,
          replyToId: checkpoint.replyToId,
          onProgress: tick => setProgress({ name, ...tick }),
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
      setProgress(null);
      uploadAbort.current = null;
      busyRef.current = false;
      setBusy(false);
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

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = draft.trim();
    if (!canWrite || (!body && files.length === 0)) return;
    if (files.length > 0) {
      if (retryUpload) { toast(txNow({ ru: "Сначала повторите или отмените предыдущую загрузку.", en: "Retry or cancel the previous upload first.", kk: "Алдымен алдыңғы жүктеуді қайталаңыз немесе тоқтатыңыз." })); return; }
      void sendAttachments({ body, files, index: 0, replyToId: reply?.id }, true);
    }
    else void deliver(body, [], true);
  }

  return (
    <div className="flex h-full min-h-0 flex-col" {...edge} style={edge.style}>
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 lg:pt-2">
        <button
          type="button"
          className="press inline-flex size-11 items-center justify-center rounded-2xl text-muted lg:hidden"
          aria-label={tx({ ru: "К списку", en: "Back to chats", kk: "Чаттар тізіміне оралу" })}
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
        </button>
        <Avatar name={room.title} image={room.image} userId={room.peerId} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{room.title}</p>
          <p className="text-xs text-faint">{room.kind === "group" ? tx({ ru: "Группа", en: "Group", kk: "Топ" }) : tx({ ru: "Личный диалог", en: "Direct message", kk: "Жеке чат" })}</p>
        </div>
        <CircleRoomSearch roomId={room.id} loaded={loadedSearchIds} onMessage={locateMessage} />
        {room.kind === "group" ? <CircleGroupActions roomId={room.id} onChanged={onRoomsChanged} onLeave={onBack}
          historyAction={<CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} inline />} />
          : room.peerId ? <CircleContacts peerId={room.peerId} onChanged={onBack}
            historyAction={<CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} inline />} />
          : <CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} />}
      </header>
      <div className="relative min-h-0 flex-1">
      <div
        ref={scroller}
        className="chat-paper h-full overflow-y-auto px-3 py-3"
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (stick.current) setWaiting(0);
        }}
      >
        <div className={cn("mx-auto w-full max-w-[46rem] space-y-1.5", rendered === null && !loadFailure && "h-full")}>
        {((hasMore ?? ((messages?.filter(message => !message.id.startsWith("local-")).length ?? 0) >= 120))) ? (
          <button type="button" className="mx-auto mb-3 block min-h-11 rounded-xl border border-line bg-elev px-4 text-sm text-muted" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : tx({ ru: "Показать более ранние сообщения", en: "Show earlier messages", kk: "Бұрынғы хабарламаларды көрсету" })}
          </button>
        ) : null}
        {rendered === null ? (
          loadFailure ? <SectionUnavailable retry={() => void pull().catch(() => undefined)} /> : <PageLoader fill />
        ) : rendered.length === 0 ? (
          <p className="text-sm text-muted">{tx({ ru: "Напишите первое сообщение, отправьте стикер или голосовое.", en: "Send the first message, sticker or voice note.", kk: "Алғашқы хабарламаны, стикерді немесе дауыстық хабарламаны жіберіңіз." })}</p>
        ) : (
          rendered.map((message, index) => {
            const day = threadDay(message.createdAt);
            const showDay = day && (!index || day !== threadDay(rendered[index - 1].createdAt));
            const code = stickerCode(message.body);
            const sticker = code && isKnownSticker(code) ? code : null;
            const voice = message.files.find((file) => file.mime.startsWith("audio/") && !isMusicFile(file.name, file.mime));
            const rest = message.files.filter((file) => file !== voice);
            const clip = splitChat(message.body);
            const images = rest.filter((file) => file.mime.startsWith("image/"));
            const others = rest.filter((file) => !file.mime.startsWith("image/"));
            const photoOnly =
              images.length > 0 &&
              !clip.text &&
              !voice &&
              others.length === 0 &&
              clip.screen.length === 0 &&
              clip.books.length === 0 &&
              clip.posts.length === 0 &&
              clip.mega.length === 0;
            const local = message.id.startsWith("local-");
            return (
              <Fragment key={message.id}>
              {showDay ? <p className="sticky top-0 z-10 mx-auto my-2 w-fit rounded-full border border-line bg-elev px-3 py-1 text-center text-xs font-medium text-muted"><time dateTime={message.createdAt}>{threadDate(message.createdAt, lang, "divider")}</time></p> : null}
              <article data-circle-message={message.id} tabIndex={-1} className={cn("group/msg flex items-end gap-2", message.mine ? "justify-end" : "justify-start")}
                style={canWrite && !local ? { touchAction: "pan-y pinch-zoom" } : undefined}
                onPointerDown={(event) => {
                  if (event.pointerType !== "touch" || !event.isPrimary || !canWrite || local || !(event.target instanceof Element) || event.target.closest("a,button,input,textarea,video,audio,iframe,[data-no-swipe]")) return;
                  swipe.current = { pointerId: event.pointerId, id: message.id, x: event.clientX, y: event.clientY, at: event.timeStamp };
                }}
                onPointerCancel={(event) => { if (swipe.current?.pointerId === event.pointerId) swipe.current = null; }}
                onPointerUp={(event) => {
                  const start = swipe.current;
                  if (!start || start.pointerId !== event.pointerId) return;
                  swipe.current = null;
                  if (start.id === message.id && isSwipeReply(event.clientX - start.x, event.clientY - start.y, event.timeStamp - start.at)) {
                    haptic("light");
                    quote(message);
                  }
                }}>
                {message.mine ? null : <PersonFace name={message.name} image={message.image} size={28} userId={message.userId} />}
                <div className={cn("flex min-w-0 max-w-[min(85%,32rem)] flex-col", photoOnly && "max-w-[16rem]", message.mine ? "items-end" : "items-start")}>
                  <CircleMessageActions roomId={room.id} message={message} otherRooms={otherRooms}
                    disabled={local} canQuote={canWrite} onChanged={onMessageChanged} onQuote={quote}
                    onReport={!message.mine && !local ? () => setReportId(message.id) : undefined}
                    footer={!local ? <CircleMessageReactions roomId={room.id} messageId={message.id}
                      counts={message.reactions ?? []} likes={message.likes} liked={message.liked} own={message.mine}
                      canWrite={canWrite} heartPending={likeBusy.includes(message.id)} onHeart={() => void like(message)}
                      onCommit={(reactions) => {
                        likeEpoch.current++;
                        refreshNeeded.current = true;
                        const update = (rows: RoomMessage[]) => rows.map(row => row.id === message.id ? { ...row, reactions } : row);
                        setMessages(rows => rows && update(rows));
                        setOlder(update);
                      }} /> : undefined}
                    body={sticker ? (
                      <div className="max-w-[9.5rem]">
                        <StickerImage code={sticker} />
                        <Meta whenAt={message.createdAt} mine={message.mine} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} />
                      </div>
                    ) : (
                      <div
                        className={cn(
                          photoOnly
                            ? "text-base"
                            : cn(
                                "rounded-3xl px-3 py-2 text-base leading-6 shadow-sm",
                                message.mine ? "rounded-br-lg bg-accent text-accent-fg" : "rounded-bl-lg border border-line bg-elev text-fg",
                              ),
                        )}
                      >
                        {!message.mine && room.kind === "group" ? (
                          <p className="mb-0.5 text-xs font-medium text-muted">{message.name}</p>
                        ) : null}
                        {message.replyTo ? (
                          <blockquote className="mb-1 max-w-full truncate border-s-2 border-current/35 ps-2 text-xs opacity-80">
                            <strong>{message.replyTo.name}</strong> · {message.replyTo.body || tx({ ru: "Вложение", en: "Attachment", kk: "Тіркеме" })}
                          </blockquote>
                        ) : null}
                        {message.editedAt ? <span className="sr-only">{tx({ ru: "Изменено", en: "Edited", kk: "Өңделген" })}</span> : null}
                        {voice ? <VoiceNote file={voice} mine={message.mine} /> : null}
                        {clip.text && !voice ? <p className="bubble-text whitespace-pre-wrap break-words"><LinkText text={clip.text}/></p> : null}
                        {clip.text && voice ? <p className={cn("bubble-text mt-1 text-xs leading-relaxed", message.mine ? "text-accent-fg/80" : "text-muted")}><LinkText text={clip.text}/></p> : null}
                        {clip.text?<LinkPreviews text={clip.text}/>:null}
                        {clip.screen.map((id) => (
                          <ScreenClip key={id} id={id} />
                        ))}
                        {clip.books.map((id) => (
                          <BookCard key={id} id={id} mine={message.mine} />
                        ))}
                        {clip.posts.map((id) => (
                          <PostCard key={id} id={id} mine={message.mine} />
                        ))}
                        {clip.mega.map((id) => (
                          <MegaCard key={id} id={id} mine={message.mine} />
                        ))}
                        {images.length > 0 ? <PhotoPile files={images} onOpen={(file) => setGallery(file.id)} /> : null}
                        {others.map((file) => (
                          <Attachment key={file.id} file={file} mine={message.mine} />
                        ))}
                        <Meta whenAt={message.createdAt} mine={message.mine} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} faint={photoOnly || !message.mine} />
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
      {waiting ? <button type="button" className="press absolute right-3 bottom-3 z-20 flex min-h-11 items-center gap-2 rounded-full border border-line bg-elev px-3 text-xs font-medium text-fg shadow-lg" onClick={scrollToLatest}>
        <span role="status">{tx({ ru: `Новых сообщений: ${waiting}`, en: `New messages: ${waiting}`, kk: `Жаңа хабарламалар: ${waiting}` })}</span><ArrowDown className="size-4" aria-hidden />
      </button> : null}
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
      {!canWrite ? <p data-circle-thread-composer className="border-t border-line bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm text-muted">{tx({
        ru: "Отправлять сообщения можно только друзьям. История доступна для чтения.",
        en: "Only friends can send messages here. You can still read the history.",
        kk: "Мұнда тек достар хабарлама жібере алады. Тарихты әлі оқуға болады.",
      })}</p> : <form data-circle-thread-composer className="border-t border-line bg-bg p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" onSubmit={(event) => void submit(event)}><div className="mx-auto w-full max-w-[46rem]">
        {reply ? <div className="mb-2 flex items-center gap-2 rounded-xl border-s-2 border-accent bg-elev px-2 text-sm">
          <p className="min-w-0 flex-1 truncate">{tx({ ru: "Ответ", en: "Reply", kk: "Жауап" })} {reply.name}: {reply.body || tx({ ru: "Вложение", en: "Attachment", kk: "Тіркеме" })}</p>
          <button type="button" className="grid size-11 place-items-center text-muted" aria-label={tx({ ru: "Не отвечать цитатой", en: "Cancel reply", kk: "Жауаптан бас тарту" })} onClick={() => setReply(null)}><X className="size-4" /></button>
        </div> : null}
        {retryUpload ? (
          <div role="status" className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-line p-2 text-sm">
            <span className="min-w-0 flex-1">{retryUpload.messageId
              ? tx({ ru: "Часть файлов отправлена. Остальные можно догрузить.", en: "Some files were sent. You can resume the rest.", kk: "Кейбір файлдар жіберілді. Қалғанын жалғастыра аласыз." })
              : tx({ ru: "Файлы не отправлены.", en: "Files were not sent.", kk: "Файлдар жіберілмеді." })}</span>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-accent" onClick={() => void sendAttachments(retryUpload, false)}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-muted" onClick={() => setRetryUpload(null)}>{tx({ ru: "Не отправлять", en: "Discard", kk: "Жібермеу" })}</button>
          </div>
        ) : null}
        {retryVoice ? (
          <div role="status" className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-line p-2 text-sm">
            <span className="min-w-0 flex-1">{tx({ ru: "Голосовое не отправлено. Запись сохранена.", en: "Voice message not sent. The recording is kept.", kk: "Дауыстық хабарлама жіберілмеді. Жазба сақталды." })}</span>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-accent" onClick={() => void deliver(retryVoice.transcript, [retryVoice.file], false, retryVoice.file)}>{tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}</button>
            <button type="button" disabled={busy} className="min-h-11 px-2 text-muted" onClick={() => setRetryVoice(null)}>{tx({ ru: "Удалить запись", en: "Discard recording", kk: "Жазбаны өшіру" })}</button>
          </div>
        ) : null}
        {attachmentMenu?<div className="mb-2 rounded-2xl border border-line bg-elev p-2"><button type="button" className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm" onClick={()=>{setAttachmentMenu(false);fileRef.current?.click();}}><Paperclip className="size-4"/>{tx({ ru: "Выбрать файл", en: "Choose file", kk: "Файл таңдау" })}</button></div>:null}
        {progress ? (
          <div className="mb-2">
            <div className="flex justify-end">
              <button type="button" className="press h-8 rounded-xl px-2 text-xs text-muted" onClick={() => uploadAbort.current?.abort()}>
                {tx({ ru: "Отменить", en: "Cancel", kk: "Бас тарту" })}
              </button>
            </div>
            <UploadMeter view={progress} />
          </div>
        ) : null}
        {files.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1 px-1">
            {files.map((file) => (
              <button
                key={`${file.name}-${file.size}-${file.lastModified}`}
                type="button"
                className="press inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-line px-2 text-xs"
                onClick={() => setFiles((current) => current.filter((item) => item !== file))}
              >
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-faint">{sizeLabel(file.size)}</span>
                <X className="size-3 shrink-0" />
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            id="circle-file"
            type="file"
            className="hidden"
            accept="*/*"
            multiple
            onChange={(event) => void onPick(event.target.files)}
          />
          <HoldHint text={tx({ ru: "Файлы. Несколько сразу, каждый до 200 МБ", en: "Files. Attach several, up to 200 MB each.", kk: "Файлдар. Әрқайсысы 200 МБ-қа дейін бірнеше файл тіркеңіз." })}>
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted"
            aria-label={tx({ ru: "Приложить файлы", en: "Attach files", kk: "Файлдарды тіркеу" })}
            aria-expanded={attachmentMenu}
            onClick={() => setAttachmentMenu(value=>!value)}
          >
            <Paperclip className="size-4" />
          </button>
          </HoldHint>
          <HoldHint text={tx({ ru: "Книга, запись, видео и файлы", en: "Book, post, video and files", kk: "Кітап, жазба, видео және файлдар" })}>
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted"
            aria-label={tx({ ru: "Выбрать из круга", en: "Choose from Circle", kk: "Кругтан таңдау" })}
            onClick={() => setFromCircle((value) => !value)}
          >
            <Library className="size-4" />
          </button>
          </HoldHint>
          <button
            type="button"
            className={cn("press inline-flex size-11 shrink-0 items-center justify-center rounded-full", stickers ? "text-fg" : "text-muted")}
            aria-label={tx({ ru: "Стикеры", en: "Stickers", kk: "Стикерлер" })}
            aria-pressed={stickers}
            onClick={() => setStickers((value) => !value)}
          >
            <Smile className="size-5" />
          </button>
          <textarea
            ref={textboxRef}
            value={draft}
            rows={1}
            maxLength={4000}
            placeholder={tx({ ru: "Сообщение", en: "Message", kk: "Хабарлама" })}
            className="field field-line max-h-32 min-w-0 flex-1 resize-none rounded-3xl text-base"
            onChange={(event) => setDraft(event.target.value)}
            onPaste={event=>{const pasted=pastedFiles(event.clipboardData);if(!pasted.length)return;event.preventDefault();if(!busyRef.current)void onPick(pasted);}}

            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const coarse = window.matchMedia("(pointer: coarse)").matches;
              if (event.key === "Enter" && !event.shiftKey && !coarse) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          {draft.trim() || files.length > 0 ? (
            <button
              type="submit"
              disabled={busy}
              className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg disabled:opacity-40"
              aria-label={tx({ ru: "Отправить", en: "Send", kk: "Жіберу" })}
            >
              <Send className="size-4" />
            </button>
          ) : (
            <VoiceHold
              disabled={busy || Boolean(retryVoice)}
              onSend={(file, transcript) => void deliver(transcript, [file], false, file)}
            />
          )}
        </div>
      </div></form>}
    </div>
  );
}

function WaTicks({ read }: { read: boolean }) {
  return (
    <svg width="16" height="11" viewBox="0 0 16 11" aria-hidden="true" className={cn("ml-0.5 inline shrink-0", read ? "text-[#53bdeb]" : "text-current opacity-55")}>
      <path d="M1.2 5.6 3.4 7.9 8.2 2.4" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.1 5.6 7.3 7.9 12.1 2.4" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Meta({ whenAt, mine, read, pending, faint, group, readBy, readerCount }: {
  whenAt: string; mine?: boolean; read?: boolean; pending: boolean; faint?: boolean;
  group?: boolean; readBy?: number; readerCount?: number;
}) {
  const tx = useTx();
  const lang = useLang();
  const label = group && readerCount
    ? read ? tx({ ru: "Прочитано всеми", en: "Read by everyone", kk: "Барлығы оқыды" })
      : tx({ ru: `Прочитали ${readBy ?? 0} из ${readerCount}`, en: `Read by ${readBy ?? 0} of ${readerCount}`, kk: `${readerCount} адамның ${readBy ?? 0} оқыды` })
    : read ? tx({ ru: "Прочитано", en: "Read", kk: "Оқылды" }) : tx({ ru: "Отправлено", en: "Sent", kk: "Жіберілді" });
  return (
    <p className={cn("mt-0.5 flex items-center justify-end gap-0.5 text-[11px] tabular-nums leading-none", faint || !mine ? "text-faint" : "text-accent-fg/75")}>
      <time dateTime={whenAt}>{threadDate(whenAt, lang, "message")}</time>
      {mine && !pending ? <span className="inline-flex" role="img" aria-label={label} title={label}><WaTicks read={Boolean(read)} /></span> : null}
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

function PhotoPile({ files, onOpen }: { files: FileMeta[]; onOpen: (file: FileMeta) => void }) {
  const pile = files.length > 1;
  const shown = pile ? files.slice(0, 4) : files;
  return (
    <div className={cn(pile ? "relative mt-1 h-32 w-40" : "mt-1")}>
      {shown.map((file, index) => (
        <Shot
          key={file.id}
          file={file}
          pile={pile}
          style={pile ? { left: index * 12, top: index * 7, zIndex: shown.length - index, transform: `rotate(${index === 0 ? -4 : index * 3.5}deg)` } : undefined}
          onOpen={onOpen}
        />
      ))}
      {files.length > shown.length ? (
        <span className="absolute right-0 bottom-0 z-10 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white">+{files.length - shown.length}</span>
      ) : null}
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
    <ImageViewer image={{ src: src || "", name: file.name }} onClose={onClose} navigation={navigation} />
  </div>;
}

function Shot({ file, pile, style, onOpen }: { file: FileMeta; pile: boolean; style?: CSSProperties; onOpen: (file: FileMeta) => void }) {
  const url = useRoomImage(file);
  if (!url) return pile ? null : <LoaderMark className="mt-1.5" />;
  return (
    <button type="button" className={cn("block text-left", pile && "absolute")} style={style} onClick={() => onOpen(file)}>
      <img src={url} loading="lazy" decoding="async" alt={file.name} className={cn("rounded-xl object-cover", pile ? "h-[6.1rem] w-[7.1rem] shadow-md ring-2 ring-bg" : "max-h-44 max-w-[15rem] rounded-2xl")} />
    </button>
  );
}

function Attachment({ file, mine }: { file: FileMeta; mine: boolean }) {
  const tx = useTx();
  const music = isMusicFile(file.name, file.mime);
  const video = file.mime.startsWith("video/");
  const { url, pending, failed, load } = useRoomFileUrl(file, music || video, Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));

  async function saveLarge() {
    try {
      const next = url || (await fetchCircleBlob(file.id));
      const link = document.createElement("a");
      link.href = next;
      link.download = file.name;
      link.click();
      if (!url) window.setTimeout(() => { forgetImageBlob(next); URL.revokeObjectURL(next); }, 15_000);
    } catch {
      toast.error(txNow({ ru: "Файл не открывается", en: "Could not open the file", kk: "Файлды ашу мүмкін болмады" }));
    }
  }

  if (music || video) {
    if (url) return music ? <MusicCard name={file.name} src={url} mine={mine} /> : <FileVideo src={url} name={file.name} />;
    return <button type="button" disabled={pending} className={chip(mine)} onClick={load}>
      <Paperclip className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{pending ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : failed ? tx({ ru: "Загрузить ещё раз", en: "Retry download", kk: "Қайта жүктеу" }) : tx({ ru: "Загрузить для воспроизведения", en: "Load to play", kk: "Ойнату үшін жүктеу" })} · {file.name}</span>
      <span className="shrink-0 opacity-70">{sizeLabel(file.size)}</span>
    </button>;
  }

  if (file.mime.startsWith("image/") && url) {
    return <ChatImage src={url} name={file.name} className="max-h-56 max-w-full rounded-2xl object-contain" />;
  }

  if (file.blob && !url) {
    return (
      <button
        type="button"
        className={cn(
          "mt-1.5 flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-left text-xs",
          mine ? "bg-black/10" : "border border-line",
        )}
        onClick={() => void saveLarge()}
      >
        <Paperclip className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{file.name}</span>
        <span className="shrink-0 opacity-70">{sizeLabel(file.size)}</span>
      </button>
    );
  }
  return (
    <a
      href={url ?? undefined}
      download={file.name}
      className={cn(
        "mt-1.5 flex items-center gap-2 rounded-2xl px-2 py-2 text-xs",
        mine ? "bg-black/10" : "border border-line",
      )}
    >
      <Paperclip className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{file.name}</span>
      <span className="shrink-0 opacity-70">{sizeLabel(file.size)}</span>
    </a>
  );
}

function chip(mine: boolean) {
  return cn(
    "mt-1.5 flex w-full items-center gap-2 rounded-2xl p-1.5 text-left text-sm",
    mine ? "bg-black/10" : "border border-line",
  );
}

function BookCard({ id, mine }: { id: string; mine: boolean }) {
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
    <button type="button" className={chip(mine)} onClick={() => rememberJump({ book: id })}>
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

function PostCard({ id, mine }: { id: string; mine: boolean }) {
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
    <button type="button" className={chip(mine)} onClick={() => rememberJump({ post: id })}>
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

function MegaCard({ id, mine }: { id: string; mine: boolean }) {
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
  if (isMusicFile(card.name, card.mime)) return <MusicCard name={card.name} src={megaFileUrl(id, "view", true)} mine={mine} />;
  return (
    <a href={megaFileUrl(id, "file", true)} className={chip(mine)}>
      <Paperclip className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{card.name}</span>
        <span className="block truncate text-xs opacity-70">{sizeLabel(card.bytes)}</span>
      </span>
    </a>
  );
}

function VoiceNote({ file, mine }: { file: FileMeta; mine: boolean }) {
  const tx = useTx();
  const { url, pending, load } = useRoomFileUrl(file, true, Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [dur, setDur] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [waveform, setWaveform] = useState<number[]>([]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const waveRequest = useRef<AbortController | null>(null);

  useEffect(() => () => { waveRequest.current?.abort(); }, [url]);

  async function readWaveform() {
    // Decode on demand, not for every loaded message. Large/imported audio uses a seek bar.
    if (!url || file.size > 2_000_000 || waveRequest.current || typeof AudioContext === "undefined") return;
    const controller = new AbortController();
    waveRequest.current = controller;
    let context: AudioContext | undefined;
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok || Number(response.headers.get("content-length")) > 2_000_000) return;
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > 2_000_000 || controller.signal.aborted) return;
      context = new AudioContext();
      const source = (await context.decodeAudioData(bytes)).getChannelData(0);
      const buckets = 24;
      const peaks = Array.from({ length: buckets }, (_, index) => {
        const from = Math.floor(source.length * index / buckets);
        const to = Math.floor(source.length * (index + 1) / buckets);
        const step = Math.max(1, Math.floor((to - from) / 96));
        let peak = 0;
        for (let i = from; i < to; i += step) peak = Math.max(peak, Math.abs(source[i]));
        return peak;
      });
      const max = Math.max(1e-5, ...peaks);
      if (!controller.signal.aborted) setWaveform(peaks.map(peak => Math.max(0.14, Math.sqrt(peak / max))));
    } catch {
      // Seeking and playback do not depend on waveform decoding.
    } finally {
      if (context) await context.close().catch(() => undefined);
    }
  }

  function toggle() {
    const node = audio.current;
    if (!node) return;
    if (node.paused) void node.play().catch(() => undefined);
    else node.pause();
  }

  function cycleSpeed() {
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    if (audio.current) audio.current.playbackRate = next;
    setSpeed(next);
  }

  const shown = dur > 0 ? (playing || at > 0 ? at : dur) : 0;
  const clock = `${Math.floor(shown / 60)}:${String(Math.floor(shown % 60)).padStart(2, "0")}`;
  const progress = dur > 0 ? Math.min(1, at / dur) : 0;

  async function decode() {
    if (!url || reading || text !== null) return;
    setReading(true);
    try {
      const blob = await fetch(url).then((res) => res.blob());
      const body = new FormData();
      body.set("file", new File([blob], file.name || "voice.webm", { type: blob.type || file.mime }));
      const res = await fetch("/api/transcribe", { method: "POST", body, credentials: "same-origin" });
      const json = (await res.json().catch(() => ({}))) as { text?: string; message?: string };
      setText(res.ok && json.text?.trim() ? json.text.trim() : json.message || tx({ ru: "Не удалось распознать", en: "Could not transcribe", kk: "Мәтінге айналдыру мүмкін болмады" }));
    } catch {
      setText(tx({ ru: "Не удалось распознать", en: "Could not transcribe", kk: "Мәтінге айналдыру мүмкін болмады" }));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="w-60 max-w-full py-1" data-no-swipe>
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full",
          mine ? "bg-accent-fg text-accent" : "bg-accent text-accent-fg",
        )}
        aria-label={!url ? tx({ ru: "Загрузить голосовое", en: "Load voice note", kk: "Дауыстық хабарламаны жүктеу" }) : playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}
        disabled={pending}
        onClick={url ? toggle : load}
      >
        {playing ? <Pause className="size-4" /> : <Mic className="size-4" />}
      </button>
      <label className="relative grid min-h-9 min-w-0 flex-1 items-center">
        {waveform.length ? <span className="pointer-events-none flex h-5 min-w-0 items-center gap-px" aria-hidden>
          {waveform.map((peak, index) => <span key={index} className={cn("h-full min-w-px flex-1 rounded-full bg-current", index / waveform.length >= progress && "opacity-25")} style={{ height: `${peak * 100}%` }} />)}
        </span> : <span className="pointer-events-none block h-1 w-full overflow-hidden rounded-full bg-current/20" aria-hidden>
          <span className="block h-full rounded-full bg-current" style={{ width: `${progress * 100}%` }} />
        </span>}
        <input type="range" className="absolute inset-0 size-full cursor-pointer opacity-0 focus-visible:opacity-100"
          aria-label={tx({ ru: "Позиция воспроизведения", en: "Playback position", kk: "Ойнату орны" })}
          min={0} max={dur || 1} step={0.05} value={Math.min(at, dur)} disabled={!dur}
          onChange={(event) => {
            const position = Number(event.currentTarget.value);
            if (audio.current) audio.current.currentTime = position;
            setAt(position);
          }} />
      </label>
      <span className="shrink-0 text-right text-[11px] tabular-nums opacity-80">{clock}</span>
      <button type="button" className="min-h-9 shrink-0 rounded-lg px-1 text-xs tabular-nums opacity-80 hover:bg-current/10"
        disabled={!url} aria-label={tx({ ru: `Скорость: ${speed}×`, en: `Playback speed: ${speed}×`, kk: `Жылдамдық: ${speed}×` })} onClick={cycleSpeed}>{speed}×</button>
      {url ? (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => { setPlaying(true); void readWaveform(); }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setAt(0);
          }}
          onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
          onDurationChange={(event) => {
            const value = event.currentTarget.duration;
            if (Number.isFinite(value) && value > 0) setDur(value);
          }}
          onLoadedMetadata={(event) => {
            const value = event.currentTarget.duration;
            if (Number.isFinite(value) && value > 0) setDur(value);
          }}
        />
      ) : null}
    </div>
    <button type="button" className="press mt-1 max-w-full text-left text-xs leading-snug opacity-80" disabled={!url || reading || text !== null} onClick={() => void decode()}>
      {reading ? tx({ ru: "Расшифровка…", en: "Transcribing…", kk: "Мәтінге айналдырылуда…" }) : text === null ? tx({ ru: "Расшифровать", en: "Transcribe", kk: "Мәтінге айналдыру" }) : text}
    </button>
    </div>
  );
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
      <button type="button" className="press grid size-11 place-items-center rounded-full border border-line text-muted"
        aria-label={remove} title={remove} onClick={discard}><X className="size-4" aria-hidden /></button>
      <button type="button" className="press grid size-11 place-items-center rounded-full bg-accent text-accent-fg disabled:opacity-40"
        aria-label={send} title={send} disabled={disabled} onClick={() => void confirmSend()}><Send className="size-4" aria-hidden /></button>
    </div>;
  }

  const hint = phase === "rec"
    ? tx({ ru: `${seconds} с. Отпустите для подтверждения, смахните вверх или влево для отмены.`, en: `${seconds} s. Release to review, swipe up or left to cancel.`, kk: `${seconds} с. Растау үшін босатыңыз, бас тарту үшін жоғары не солға сырғытыңыз.` })
    : tx({ ru: "Удержите для голосового", en: "Hold to record", kk: "Дауыс жазу үшін басып тұрыңыз" });
  return (
    <button
      type="button"
      disabled={disabled}
      className="press inline-flex size-11 shrink-0 touch-none items-center justify-center rounded-full bg-accent text-accent-fg disabled:opacity-40"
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
