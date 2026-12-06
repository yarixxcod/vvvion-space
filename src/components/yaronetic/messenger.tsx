import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { AgentThread } from "@/components/yaronetic/agent-thread";
import { AGENT_ROOM_ID, readAgentProfile } from "@/lib/social/circle-agent";
import {LinkText,LinkPreviews} from "./chat-link";
import { pastedFiles } from "@/lib/clipboard-images";
import { ChatImage, ImageViewer } from "./chat-image";
import {StickerPicker, StickerImage} from "@/components/yaronetic/sticker-picker";
import {setRoomMessageLike} from "@/lib/social/messenger";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { SourcePicker } from "@/components/yaronetic/source-picker";
import { sizeLabel, UploadMeter, type UploadView } from "@/components/yaronetic/upload-meter";
import { ArrowLeft,  AudioLines, BookOpen, Check, Library, Mic, Newspaper, Paperclip, Pause, Plus, Send, Smile, X } from "lucide-react";
import { CircleMessageReactions } from "./circle-message-reactions";
import { LikePin } from "@/components/yaronetic/message-like";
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
import { Holdable } from "@/components/yaronetic/hold-sheet";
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
import { useTx } from "@/lib/lang";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { rememberJump } from "@/lib/jump";
import { isMusicFile } from "@/lib/music/tags";
import { splitChat } from "@/lib/screen/mark";
import { readBookCard } from "@/lib/books/shelf";
import { readPostCard } from "@/lib/social/feed";
import { readMegaCard } from "@/lib/social/mega";
import { megaFileUrl } from "@/lib/social/mega-upload";
import { WishCarousel } from "@/components/yaronetic/wishes";
import { cn } from "@/lib/utils";
import { CIRCLE_MAX_BYTES, circleFilePath, fetchCircleBlob, uploadCircleFile } from "@/lib/social/circle-upload";
import { mergeCircleRows, sendCircleBatch, shiftedCircleRows, threadedDraftKey, type CircleUploadBatch } from "@/lib/social/circle-outbox";
import { CircleClearHistory, CircleContacts, CircleGroupActions, CircleMessageActions, type CircleMessageChange } from "./circle-management-ui";
import { forgetImageBlob, rememberImageBlob } from "@/lib/image-download";

function when(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === "string" ? reader.result : "";
      resolve(raw.split(",")[1] || "");
    };
    reader.onerror = () => reject(new Error("Файл не удалось прочитать"));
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

export { useCircleUnread } from "./use-circle-unread";

export function Messenger({ openRoom = null }: { openRoom?: string | null }) {
  const owner = useCurrentUserState().user?.id;
  return owner ? <MessengerSession key={owner} owner={owner} openRoom={openRoom} /> : null;
}

function MessengerSession({ owner, openRoom }: { owner: string; openRoom: string | null }) {
  const openingDm = useRef(false);
  const [openingPerson, setOpeningPerson] = useState<string | null>(null);
  const outbox = useRef(new Map<string, UnsentRoomItems>());
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [agent, setAgent] = useState<Awaited<ReturnType<typeof readAgentProfile>>>(null);
  const [friends, setFriends] = useState<Person[]>([]);
  const [requests, setRequests] = useState<Person[]>([]);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundPerson[] | null>(null);
  const [roomId, setRoomId] = useState<string | null>(openRoom);
  const [groupOpen, setGroupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (openRoom) setRoomId(openRoom);
  }, [openRoom]);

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

  const refreshLists = useCallback(async () => {
    try {
      const [nextRooms, nextFriends, nextRequests] = await Promise.all([
        listRooms(),
        listFriends(),
        listRequests(),
      ]);
      setRooms(nextRooms);
      setFriends(nextFriends);
      setRequests(nextRequests);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Круг недоступен");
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
          toast.error(err instanceof Error ? err.message : "Поиск не удался");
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
      setRoomId(room.id);
      void refreshLists();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось открыть диалог");
    } finally {
      openingDm.current = false;
      setOpeningPerson(null);
    }
  }

  const active = rooms.find((room) => room.id === roomId) ?? null;

  return (
    <div className="relative flex h-full min-h-0">
      <div className={cn("flex min-h-0 w-full flex-col xl:w-80 xl:border-r xl:border-line", roomId && "hidden xl:flex")}>
        <div className="flex items-center gap-2 px-3 pt-3">
          <input
            id="circle-people"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Имя или почта друга"
            className="field"
          />
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted"
            aria-label="Новая группа"
            onClick={() => setGroupOpen(true)}
          >
            <Plus className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {error && isNetworkError(error) ? <SectionUnavailable retry={() => void refreshLists()} /> : error ? <p className="px-2 py-2 text-sm text-danger">{loadError(error, "Круг недоступен")}</p> : null}
          {found ? (
            <section className="mb-3">
              <p className="px-2 py-1 text-xs text-faint">Люди</p>
              {found.length === 0 ? (
                <p className="px-2 py-2 text-sm text-muted">Никого не нашли.</p>
              ) : (
                found.map((person) => (
                  <PersonRow
                    key={person.id}
                    person={person}
                    action={
                      openingPerson === person.id ? "Открываем…" : person.relation === "friend"
                        ? "Написать"
                        : person.relation === "pending-out"
                          ? "Ждём"
                          : person.relation === "pending-in"
                            ? "Принять"
                            : "Добавить"
                    }
                    disabled={person.relation === "pending-out" || (person.relation === "friend" && openingPerson !== null)}
                    onClick={() => {
                      if (person.relation === "friend") void startWith(person);
                      else if (person.relation === "pending-in") {
                        void respondFriend({ data: { id: person.id, accept: true } })
                          .then(() => {
                            setFound((current) =>
                              current?.map((item) => (item.id === person.id ? { ...item, relation: "friend" } : item)) ?? null,
                            );
                            return refreshLists();
                          })
                          .catch((err) => toast.error(err instanceof Error ? err.message : "Не удалось"));
                      } else if (person.relation === "none") {
                        void requestFriend({ data: person.id })
                          .then(() => {
                            toast("Заявка отправлена");
                            setFound((current) =>
                              current?.map((item) =>
                                item.id === person.id ? { ...item, relation: "pending-out" } : item,
                              ) ?? null,
                            );
                            void refreshLists();
                          })
                          .catch((err) => toast.error(err instanceof Error ? err.message : "Не удалось"));
                      }
                    }}
                  />
                ))
              )}
            </section>
          ) : null}
          {requests.length > 0 ? (
            <section className="mb-3">
              <p className="px-2 py-1 text-xs text-faint">Заявки в друзья</p>
              {requests.map((person) => (
                <div key={person.id} className="flex items-center gap-1 px-1">
                  <Avatar name={person.name} image={person.image} userId={person.id} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{person.name}</p>
                  </div>
                  <button
                    type="button"
                    className="press inline-flex size-9 items-center justify-center rounded-xl bg-accent text-accent-fg"
                    aria-label="Принять"
                    onClick={() =>
                      void respondFriend({ data: { id: person.id, accept: true } })
                        .then(() => refreshLists())
                        .catch((err) => toast.error(err instanceof Error ? err.message : "Не удалось"))
                    }
                  >
                    <Check className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="press inline-flex size-9 items-center justify-center rounded-xl text-muted"
                    aria-label="Отклонить"
                    onClick={() =>
                      void respondFriend({ data: { id: person.id, accept: false } })
                        .then(() => refreshLists())
                        .catch((err) => toast.error(err instanceof Error ? err.message : "Не удалось"))
                    }
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ))}
            </section>
          ) : null}
          <section>
            <p className="px-2 py-1 text-xs text-faint">Диалоги</p>
            <button type="button" className={cn("press mb-1 flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-left hover:bg-subtle", roomId === AGENT_ROOM_ID && "bg-subtle")} onClick={() => setRoomId(AGENT_ROOM_ID)}>
              <span className="shrink-0">
                <PersonFace name="VVVion Agent" image={agent?.image} userId={agent?.id} size={40} pressable={false} />
              </span>
              <span>
                <span className="block text-sm font-medium">VVVion Agent</span>
                <span className="block text-xs text-faint">Объявления и уведомления</span>
              </span>
            </button>
            {rooms.length === 0 ? (
              <p className="px-2 py-3 text-sm text-muted">
                Найдите друга по имени или почте, примите заявку — и можно писать, слать фото, стикеры и голосовые.
              </p>
            ) : (
              rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    haptic("selection");
                    setRoomId(room.id);
                  }}
                  className={cn(
                    "press flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-left",
                    room.id === roomId ? "bg-subtle" : "hover:bg-subtle",
                  )}
                >
                  <Avatar name={room.title} image={room.image} userId={room.peerId} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-sm font-medium">{room.title}</span>
                      <span className="ml-auto shrink-0 text-xs text-faint">{when(room.at)}</span>
                    </span>
                    <span className="block truncate text-xs text-faint">{room.preview}</span>
                  </span>
                  {room.unread > 0 ? (
                    <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs font-medium text-accent-fg">
                      {room.unread > 9 ? "9+" : room.unread}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </section>
          {!found ? (
            <section className="mt-3">
              <div className="flex items-center justify-between px-2">
                <p className="py-1 text-xs text-faint">Друзья</p>
                <CircleContacts onChanged={() => void refreshLists()} />
              </div>
              {friends.map((person) => (
                <div key={person.id} className="flex items-center gap-1 pr-1">
                  <div className="min-w-0 flex-1">
                    <PersonRow person={person} action={openingPerson === person.id ? "Открываем…" : "Написать"} disabled={openingPerson !== null} onClick={() => void startWith(person)} />
                  </div>
                  <CircleContacts peerId={person.id} onChanged={() => {
                    if (rooms.find(r => r.id === roomId)?.peerId === person.id) closeRoom();
                    else void refreshLists();
                  }} />
                </div>
              ))}
            </section>
          ) : null}
        </div>
        <WishCarousel embedded />
      </div>
      <div className={cn("min-h-0 min-w-0 flex-1 flex-col", roomId ? "flex" : "hidden xl:flex")}>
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
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <div className="w-full max-w-sm">
              <p className="font-serif text-3xl">Напишите другу</p>
              <div className="mt-4 grid gap-2">
                <button type="button" className="press h-11 rounded-2xl border border-line bg-elev text-sm font-medium" onClick={() => setGroupOpen(true)}>
                  Новая группа
                </button>
                <button
                  type="button"
                  className="press h-11 rounded-2xl border border-line bg-elev text-sm font-medium"
                  onClick={() => window.dispatchEvent(new CustomEvent("vv-circle-tab", { detail: "bank" }))}
                >
                  Пригласить по ссылке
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
        className="press h-9 shrink-0 rounded-xl border border-line px-2.5 text-xs text-muted disabled:opacity-40"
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
  const draftKey = threadedDraftKey(owner, room.id);
  const [messages, setMessages] = useState<RoomMessage[] | null>(null);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [older, setOlder] = useState<RoomMessage[]>([]);
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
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
  const rendered = messages && mergeCircleRows(older, messages);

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
      toast.error(error instanceof Error ? error.message : "Лайк не сохранился");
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
      return [...merged, ...acknowledged.current.values(), ...pending];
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
      toast.error(error instanceof Error ? error.message : "Не удалось загрузить историю");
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
      toast("Отправлено. Переписка обновится после восстановления связи.");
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
        setLoadFailure(err instanceof Error ? err.message : "Переписка недоступна");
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
    for (const item of messages) {
      if (heard.current.has(item.id)) continue;
      heard.current.add(item.id);
      if (!item.mine && !item.id.startsWith("local-")) playSound("message");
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
        toast("Не больше 8 файлов");
        break;
      }
      if (file.size > CIRCLE_MAX_BYTES) {
        toast.error("Файл больше 200 МБ");
        continue;
      }
      if (file.size < 1) {
        toast.error("Файл пустой");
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
      toast.error(err instanceof Error ? err.message : "Не отправилось");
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
      name: "Вы",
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
        const name = pending.length > 1 ? `${file.name} · ${index + 1} из ${pending.length}` : file.name;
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
        const message = sent.error instanceof Error ? sent.error.message : "Не удалось отправить";
        if (message === "Загрузка отменена") toast(message);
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
      name: "Вы",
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
      toast.error(err instanceof Error ? err.message : "Не удалось отправить");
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
      if (retryUpload) { toast("Сначала повторите или отмените предыдущую загрузку."); return; }
      void sendAttachments({ body, files, index: 0, replyToId: reply?.id }, true);
    }
    else void deliver(body, [], true);
  }

  return (
    <div className="flex h-full min-h-0 flex-col" {...edge} style={edge.style}>
      <header className="flex items-center gap-2 border-b border-line px-2 py-2">
        <button
          type="button"
          className="press inline-flex size-11 items-center justify-center rounded-2xl text-muted sm:hidden"
          aria-label="К списку"
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
        </button>
        <Avatar name={room.title} image={room.image} userId={room.peerId} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{room.title}</p>
          <p className="text-xs text-faint">{room.kind === "group" ? "Группа" : "Личный диалог"}</p>
        </div>
        <CircleClearHistory roomId={room.id} onCleared={onHistoryCleared} />
        {room.kind === "group" ? <CircleGroupActions roomId={room.id} onChanged={onRoomsChanged} onLeave={onBack} />
          : room.peerId ? <CircleContacts peerId={room.peerId} onChanged={onBack} /> : null}
      </header>
      <div
        ref={scroller}
        className="chat-paper min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3"
        onScroll={(event) => {
          const el = event.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {((hasMore ?? ((messages?.filter(message => !message.id.startsWith("local-")).length ?? 0) >= 120))) ? (
          <button type="button" className="mx-auto mb-3 block min-h-11 rounded-xl border border-line bg-elev px-4 text-sm text-muted" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? tx({ ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" }) : tx({ ru: "Показать более ранние сообщения", en: "Show earlier messages", kk: "Бұрынғы хабарламаларды көрсету" })}
          </button>
        ) : null}
        {rendered === null ? (
          loadFailure ? <SectionUnavailable retry={() => void pull().catch(() => undefined)} /> : <PageLoader compact />
        ) : rendered.length === 0 ? (
          <p className="text-sm text-muted">Напишите первое сообщение, стикер или голосовое.</p>
        ) : (
          rendered.map((message) => {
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
              <article key={message.id} className={cn("group/msg flex items-end gap-2", message.mine ? "justify-end" : "justify-start")}>
                {message.mine ? null : <PersonFace name={message.name} image={message.image} size={28} userId={message.userId} />}
                <div className={cn("flex min-w-0 max-w-[min(85%,32rem)] flex-col", photoOnly && "max-w-[16rem]", message.mine ? "items-end" : "items-start")}>
                  <div className="relative mb-3 max-w-full">
                    {sticker ? (
                      <Holdable text={sticker} liked={message.liked} onLike={local ? undefined : () => void like(message)} onReport={!message.mine && !local ? () => setReportId(message.id) : undefined} className="max-w-[9.5rem]">
                        <StickerImage code={sticker} />
                        <Meta whenAt={message.createdAt} mine={message.mine} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} />
                      </Holdable>
                    ) : (
                      <Holdable
                        text={clip.text}
                        liked={message.liked}
                        onLike={local ? undefined : () => void like(message)}
                        onReport={!message.mine && !local ? () => setReportId(message.id) : undefined}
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
                            <strong>{message.replyTo.name}</strong> · {message.replyTo.body || "Вложение"}
                          </blockquote>
                        ) : null}
                        {message.editedAt ? <span className="sr-only">Изменено</span> : null}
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
                        {images.length > 0 ? <PhotoPile files={images} /> : null}
                        {others.map((file) => (
                          <Attachment key={file.id} file={file} mine={message.mine} />
                        ))}
                        <Meta whenAt={message.createdAt} mine={message.mine} read={message.read} pending={local} group={room.kind === "group"} readBy={message.readBy} readerCount={message.readerCount} faint={photoOnly || !message.mine} />
                      </Holdable>
                    )}
                    {!local ? <LikePin count={message.likes} liked={message.liked} busy={likeBusy.includes(message.id)} end onClick={() => void like(message)} /> : null}
                  </div>
                  {!local && canWrite ? <CircleMessageReactions roomId={room.id} messageId={message.id}
                    counts={message.reactions ?? []} own={message.mine}
                    onCommit={(reactions) => setMessages((rows) => rows?.map((row) => row.id === message.id ? { ...row, reactions } : row) ?? rows)} /> : null}
                </div>
                {local ? null : <CircleMessageActions roomId={room.id} message={message} otherRooms={otherRooms}
                  onChanged={onMessageChanged} onQuote={quoted => {
                    setReply(quoted);
                    window.requestAnimationFrame(() => textboxRef.current?.focus());
                  }} />}
              </article>
            );
          })
        )}
      </div>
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
      {!canWrite ? <p className="border-t border-line bg-bg p-3 text-sm text-muted">{tx({
        ru: "Отправлять сообщения можно только друзьям. История доступна для чтения.",
        en: "Only friends can send messages here. You can still read the history.",
        kk: "Мұнда тек достар хабарлама жібере алады. Тарихты әлі оқуға болады.",
      })}</p> : <form className="border-t border-line bg-bg p-2" onSubmit={(event) => void submit(event)}>
        {reply ? <div className="mb-2 flex items-center gap-2 rounded-xl border-s-2 border-accent bg-elev px-2 text-sm">
          <p className="min-w-0 flex-1 truncate">Ответ {reply.name}: {reply.body || "Вложение"}</p>
          <button type="button" className="grid size-11 place-items-center text-muted" aria-label="Не отвечать цитатой" onClick={() => setReply(null)}><X className="size-4" /></button>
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
        {attachmentMenu?<div className="mb-2 rounded-2xl border border-line bg-elev p-2"><button type="button" className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm" onClick={()=>{setAttachmentMenu(false);fileRef.current?.click();}}><Paperclip className="size-4"/>Выбрать файл</button></div>:null}
        {progress ? (
          <div className="mb-2">
            <div className="flex justify-end">
              <button type="button" className="press h-8 rounded-xl px-2 text-xs text-muted" onClick={() => uploadAbort.current?.abort()}>
                Отменить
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
          <HoldHint text="Файлы. Несколько сразу, каждый до 200 МБ">
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted"
            aria-label="Приложить файлы"
            aria-expanded={attachmentMenu}
            onClick={() => setAttachmentMenu(value=>!value)}
          >
            <Paperclip className="size-4" />
          </button>
          </HoldHint>
          <HoldHint text="Книга, запись, видео и файлы">
          <button
            type="button"
            className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted"
            aria-label="Выбрать из круга"
            onClick={() => setFromCircle((value) => !value)}
          >
            <Library className="size-4" />
          </button>
          </HoldHint>
          <button
            type="button"
            className={cn("press inline-flex size-11 shrink-0 items-center justify-center rounded-full", stickers ? "text-fg" : "text-muted")}
            aria-label="Стикеры"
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
            placeholder="Сообщение"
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
              aria-label="Отправить"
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
      </form>}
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
  const label = group && readerCount
    ? read ? tx({ ru: "Прочитано всеми", en: "Read by everyone", kk: "Барлығы оқыды" })
      : tx({ ru: `Прочитали ${readBy ?? 0} из ${readerCount}`, en: `Read by ${readBy ?? 0} of ${readerCount}`, kk: `${readerCount} адамның ${readBy ?? 0} оқыды` })
    : read ? tx({ ru: "Прочитано", en: "Read", kk: "Оқылды" }) : tx({ ru: "Отправлено", en: "Sent", kk: "Жіберілді" });
  return (
    <p className={cn("mt-0.5 flex items-center justify-end gap-0.5 text-[11px] tabular-nums leading-none", faint || !mine ? "text-faint" : "text-accent-fg/75")}>
      <span>{when(whenAt)}</span>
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

function PhotoPile({ files }: { files: FileMeta[] }) {
  const [open, setOpen] = useState<FileMeta | null>(null);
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
          onOpen={setOpen}
        />
      ))}
      {files.length > shown.length ? (
        <span className="absolute right-0 bottom-0 z-10 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white">+{files.length - shown.length}</span>
      ) : null}
      {open ? <RoomGallery files={files} initialId={open.id} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function RoomGallery({ files, initialId, onClose }: { files: FileMeta[]; initialId: string; onClose: () => void }) {
  const [index, setIndex] = useState(Math.max(0, files.findIndex(file => file.id === initialId)));
  const at = Math.min(index, files.length - 1);
  const file = files[at];
  if (!file) return null;
  return <RoomGalleryImage key={file.id} file={file} onClose={onClose} navigation={files.length > 1 ? { index: at, total: files.length, previous: () => setIndex((at + files.length - 1) % files.length), next: () => setIndex((at + 1) % files.length) } : undefined} />;
}
function RoomGalleryImage({ file, onClose, navigation }: { file: FileMeta; onClose: () => void; navigation?: { index: number; total: number; previous: () => void; next: () => void } }) {
  const src = useRoomImage(file);
  return <ImageViewer image={{src: src || "", name: file.name}} onClose={onClose} navigation={navigation} />;
}

function Shot({ file, pile, style, onOpen }: { file: FileMeta; pile: boolean; style?: CSSProperties; onOpen: (file: FileMeta) => void }) {
  const url = useRoomImage(file);
  if (!url) return pile ? null : <LoaderMark className="vv-loader-sm mt-1.5" />;
  return (
    <button type="button" className={cn("block text-left", pile && "absolute")} style={style} onClick={() => onOpen(file)}>
      <img src={url} loading="lazy" decoding="async" alt={file.name} className={cn("rounded-xl object-cover", pile ? "h-[6.1rem] w-[7.1rem] shadow-md ring-2 ring-bg" : "max-h-44 max-w-[15rem] rounded-2xl")} />
    </button>
  );
}

function Attachment({ file, mine }: { file: FileMeta; mine: boolean }) {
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
      toast.error("Файл не открывается");
    }
  }

  if (music || video) {
    if (url) return music ? <MusicCard name={file.name} src={url} mine={mine} /> : <FileVideo src={url} name={file.name} />;
    return <button type="button" disabled={pending} className={chip(mine)} onClick={load}>
      <Paperclip className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{pending ? "Загружаем…" : failed ? "Загрузить ещё раз" : "Загрузить для воспроизведения"} · {file.name}</span>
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
  if (card === null) return <p className="mt-1 text-xs opacity-70">Книга не открывается</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">Книга…</p>;
  return (
    <button type="button" className={chip(mine)} onClick={() => rememberJump({ book: id })}>
      {card.cover ? <img src={card.cover} alt="" className="size-12 shrink-0 rounded-xl object-cover" /> : (
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-black/10">
          <BookOpen className="size-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{card.title}</span>
        <span className="block truncate text-xs opacity-70">{card.author || "Читальня"} · Читать</span>
      </span>
    </button>
  );
}

function PostCard({ id, mine }: { id: string; mine: boolean }) {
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
  if (card === null) return <p className="mt-1 text-xs opacity-70">Запись не открывается</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">Запись…</p>;
  return (
    <button type="button" className={chip(mine)} onClick={() => rememberJump({ post: id })}>
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-black/10">
        <Newspaper className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{card.body || "Запись"}</span>
        <span className="block truncate text-xs opacity-70">{card.author} · Открыть</span>
      </span>
    </button>
  );
}

function MegaCard({ id, mine }: { id: string; mine: boolean }) {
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
  if (card === null) return <p className="mt-1 text-xs opacity-70">Файл не открывается</p>;
  if (!card) return <p className="mt-1 text-xs opacity-70">Файл…</p>;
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
  const { url, pending, load } = useRoomFileUrl(file, true, Boolean(file.blob && file.size > AUTO_ATTACHMENT_BYTES));
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [dur, setDur] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  function toggle() {
    const node = audio.current;
    if (!node) return;
    if (node.paused) void node.play();
    else node.pause();
  }

  const shown = dur > 0 ? (playing ? at : dur) : 0;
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
      setText(res.ok && json.text?.trim() ? json.text.trim() : json.message || "Не разобрать");
    } catch {
      setText("Не разобрать");
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="min-w-[12.5rem] py-1">
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full",
          mine ? "bg-accent-fg text-accent" : "bg-accent text-accent-fg",
        )}
        aria-label={!url ? "Загрузить голосовое" : playing ? "Пауза" : "Слушать"}
        disabled={pending}
        onClick={url ? toggle : load}
      >
        {playing ? <Pause className="size-4" /> : <Mic className="size-4" />}
      </button>
      <span className="relative h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-current/20">
        <span className="absolute inset-y-0 left-0 rounded-full bg-current" style={{ width: `${progress * 100}%` }} />
      </span>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums opacity-80">{clock}</span>
      {url ? (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => setPlaying(true)}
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
      {reading ? "Расшифровка…" : text === null ? "Расшифровать" : text}
    </button>
    </div>
  );
}

function mimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function VoiceHold({
  disabled,
  onSend,
}: {
  disabled: boolean;
  onSend: (file: { name: string; mime: string; data: string }, transcript: string) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "rec" | "work">("idle");
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const tickRef = useRef(0);
  const want = useRef(false);

  useEffect(() => {
    return () => {
      window.clearInterval(tickRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const rec = recRef.current;
      if (rec && rec.state !== "inactive") {
        rec.onstop = null;
        rec.stop();
      }
    };
  }, []);

  function release() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function finish(blob: Blob) {
    setPhase("work");
    try {
      if (blob.size < 400) {
        toast("Запись слишком короткая");
        return;
      }
      if (blob.size > 1_200_000) {
        toast.error("Голосовое больше 1,2 МБ");
        return;
      }
      const raw = (blob.type || "audio/webm").split(";")[0] || "audio/webm";
      const type = raw === "video/webm" || raw === "audio/webm" ? "audio/webm" : raw.includes("mp4") ? "audio/mp4" : "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : "webm";
      const data = await blobToBase64(blob);
      onSend({ name: `voice.${ext}`, mime: type, data }, "");
    } finally {
      setPhase("idle");
      setSeconds(0);
    }
  }

  async function start() {
    if (disabled || phase !== "idle" || want.current) return;
    want.current = true;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      want.current = false;
      toast.error("В этом браузере нет микрофона");
      return;
    }
    const chosen = mimeType();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      want.current = false;
      toast.error("Нет доступа к микрофону");
      return;
    }
    if (!want.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;
    chunksRef.current = [];
    const rec = new MediaRecorder(stream, chosen ? { mimeType: chosen } : undefined);
    recRef.current = rec;
    rec.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
      release();
      void finish(blob);
    };
    rec.start();
    setPhase("rec");
    setSeconds(0);
    tickRef.current = window.setInterval(() => {
      setSeconds((value) => {
        if (value >= 59) {
          rec.stop();
          window.clearInterval(tickRef.current);
          return value;
        }
        return value + 1;
      });
    }, 1000);
  }

  function stop() {
    want.current = false;
    window.clearInterval(tickRef.current);
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else {
      release();
      setPhase("idle");
    }
  }

  if (phase === "work") {
    return <span className="grid size-11 shrink-0 place-items-center text-xs text-faint">…</span>;
  }
  return (
    <button
      type="button"
      disabled={disabled}
      className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg disabled:opacity-40"
      aria-label={phase === "rec" ? `Отпустить, чтобы отправить, ${seconds} с` : "Удержите для голосового"}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        void start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      {phase === "rec" ? <AudioLines className="size-5" /> : <Mic className="size-4" />}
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
      toast.error(err instanceof Error ? err.message : "Не удалось создать группу");
      setBusy(false);
    }
  }

  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-elev" {...edge} style={edge.style}>
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <div className="flex min-w-0 items-center gap-1">
          <BackButton onClick={onClose} label="Назад" />
          <p className="truncate text-sm font-medium">Новая группа</p>
        </div>
        <button type="button" className="press hidden size-11 text-muted md:inline-flex" aria-label="Закрыть" onClick={onClose}>
          <X className="mx-auto size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Название"
          maxLength={48}
          className="field"
        />
        <p className="mt-3 px-1 text-xs text-faint">Кого позвать</p>
        {friends.length === 0 ? (
          <p className="px-1 py-2 text-sm text-muted">Сначала добавьте друзей.</p>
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
          {busy ? "Создаём…" : "Создать"}
        </button>
      </div>
    </div>
  );
}
