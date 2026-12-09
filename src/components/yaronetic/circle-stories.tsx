import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ImagePlus,
  Pause,
  Play,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { useTx } from "@/lib/lang";
import "./circle-stories.css";

const ROOT = "/api/circle/stories";
const PHOTO_MS = 5000;
const VIDEO_SECONDS = 15;
const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_MIME = ["video/mp4", "video/webm"];
const FILE_TYPES = [...PHOTO_MIME, ...VIDEO_MIME].join(",");
const MAX_PHOTO = 4 * 1024 * 1024;
const MAX_VIDEO = 8 * 1024 * 1024;

export type StoryFriend = { id: string; name: string; image?: string | null };
type Story = {
  id: string;
  author: StoryFriend;
  kind: "photo" | "video";
  createdAt: string;
  expiresAt: string;
  seen: boolean;
};
type Feed = { viewerId: string; stories: Story[] };
type ViewerStats = { count: number; recent: (StoryFriend & { viewedAt: string })[] };
type Reel = { stories: Story[]; index: number; key: number };
type FileIssue = "format" | "size" | "duration" | "decode" | "limit" | "network";
type Tx = ReturnType<typeof useTx>;

function path(story: Story) {
  return `${ROOT}/${encodeURIComponent(story.id)}`;
}

function Avatar({ person, size = 42 }: { person: StoryFriend; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const image = person.image;
  return image && image !== failed && /^(?:\/(?!\/)|https:\/\/)/i.test(image) ? (
    <img
      src={image}
      alt=""
      className="person-photo"
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(image)}
    />
  ) : (
    <span
      className="person-letter"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.44) }}
      aria-hidden="true"
    >
      {Array.from(person.name.trim())[0]?.toUpperCase() || "?"}
    </span>
  );
}

function showIssue(issue: FileIssue, tx: Tx) {
  switch (issue) {
    case "format":
      return tx({
        ru: "Выбери фото JPEG, PNG или WebP либо видео MP4 или WebM.",
        en: "Choose a JPEG, PNG, WebP, MP4 or WebM file.",
        kk: "JPEG, PNG, WebP, MP4 немесе WebM файлын таңдаңыз.",
      });
    case "size":
      return tx({
        ru: "Фото должно быть до 4 МБ, видео — до 8 МБ.",
        en: "Photos can be up to 4 MB and videos up to 8 MB.",
        kk: "Фото 4 МБ-тан, видео 8 МБ-тан аспауы керек.",
      });
    case "duration":
      return tx({
        ru: "Обрежь видео до 15 секунд и попробуй ещё раз.",
        en: "Trim the video to 15 seconds and try again.",
        kk: "Видеоны 15 секундқа дейін қысқартып, қайталап көріңіз.",
      });
    case "decode":
      return tx({
        ru: "Не получилось открыть этот файл. Попробуй другой.",
        en: "This file could not be opened. Try a different one.",
        kk: "Файлды ашу мүмкін болмады. Басқа файлды көріңіз.",
      });
    case "limit":
      return tx({
        ru: "Достигнут лимит сторис. Удали старую или подожди, пока она исчезнет.",
        en: "Story limit reached. Delete an old story or wait for it to expire.",
        kk: "Сторис шегіне жеттіңіз. Ескі стористі жойыңыз немесе оның өшуін күтіңіз.",
      });
    default:
      return tx({
        ru: "Не удалось опубликовать сторис. Попробуй ещё раз.",
        en: "Could not publish the story. Try again.",
        kk: "Стористі жариялау мүмкін болмады. Қайталап көріңіз.",
      });
  }
}

export function CircleStories({
  friends,
  onFriend,
  accountId,
}: {
  friends: readonly StoryFriend[];
  onFriend: (id: string) => void;
  accountId?: string;
}) {
  // Keyed state: never retain the previous account's stories or open dialog.
  return <StoryStrip key={accountId ?? "active"} friends={friends} onFriend={onFriend} />;
}

function StoryStrip({
  friends,
  onFriend,
}: {
  friends: readonly StoryFriend[];
  onFriend: (id: string) => void;
}) {
  const tx = useTx();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [compose, setCompose] = useState(false);
  const [reel, setReel] = useState<Reel | null>(null);
  const request = useRef<AbortController | null>(null);
  const focus = useRef<HTMLButtonElement | null>(null);
  const addButton = useRef<HTMLButtonElement | null>(null);
  const sequence = useRef(0);

  const refresh = useCallback(() => {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    void fetch(ROOT, { signal: current.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw Error("stories");
        const result: Feed = await response.json();
        if (typeof result.viewerId !== "string" || !Array.isArray(result.stories))
          throw Error("stories");
        if (!current.signal.aborted) {
          setFeed(result);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!current.signal.aborted) setFailed(true);
      });
  }, []);

  useEffect(() => {
    refresh();
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("vv-circle-contacts-updated", refresh);
    const interval = window.setInterval(onVisible, 60_000);
    return () => {
      request.current?.abort();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("vv-circle-contacts-updated", refresh);
      window.clearInterval(interval);
    };
  }, [refresh]);

  // Keep a visible ring only as long as at least one story is active. During a
  // viewer session the sequence stays stable; media access is rechecked by API.
  const stories = (feed?.stories ?? []).filter((row) => Date.parse(row.expiresAt) > Date.now());
  const groups = new Map<string, Story[]>();
  for (const story of stories) {
    const rows = groups.get(story.author.id);
    if (rows) rows.push(story);
    else groups.set(story.author.id, [story]);
  }
  for (const rows of groups.values())
    rows.sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
    );
  const self = feed?.viewerId ? groups.get(feed.viewerId)?.[0]?.author : undefined;
  const others = Array.from(groups.values()).map((rows) => rows[0].author);
  const hasNew = (id: string) => groups.get(id)?.some((row) => !row.seen) ?? false;
  const friendIds = new Set(friends.map((friend) => friend.id));
  const people = [
    ...(self ? [self] : []),
    ...friends.filter((friend) => friend.id !== feed?.viewerId && hasNew(friend.id)),
    ...friends.filter((friend) => friend.id !== feed?.viewerId && !hasNew(friend.id)),
    ...others.filter((person) => person.id !== feed?.viewerId && !friendIds.has(person.id)),
  ];
  // Follow other authors with stories, but don't jump out of your own preview.
  const watch = (id: string) => {
    const active = groups.get(id);
    if (!active?.length) {
      onFriend(id);
      return;
    }
    const order = people
      .filter((person) => person.id !== feed?.viewerId && groups.has(person.id))
      .map((person) => person.id);
    const start = order.indexOf(id);
    const rows = start < 0 ? active : order.slice(start).flatMap((key) => groups.get(key) ?? []);
    const unseen = active.findIndex((row) => !row.seen);
    setReel({ stories: rows, index: Math.max(0, unseen), key: ++sequence.current });
  };
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    (focus.current?.isConnected ? focus.current : addButton.current)?.focus();
  };
  const newLabel = tx({ ru: "Добавить", en: "Add", kk: "Қосу" });
  const selfLabel = tx({ ru: "Моя сторис", en: "My story", kk: "Менің сторисім" });
  const current = reel?.stories[reel.index];

  return (
    <section
      className="vv-stories"
      aria-label={tx({ ru: "Сторис и друзья", en: "Stories and friends", kk: "Сторис пен достар" })}
      data-circle-stories
      data-no-swipe
    >
      <ul className="vv-stories-strip">
        <li>
          <button
            ref={addButton}
            type="button"
            className="press vv-stories-person"
            aria-haspopup="dialog"
            aria-label={tx({ ru: "Добавить сторис", en: "Add a story", kk: "Сторис қосу" })}
            onClick={(event) => {
              focus.current = event.currentTarget;
              setCompose(true);
            }}
          >
            <span className="vv-stories-ring vv-stories-add">
              <Plus size={22} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="vv-stories-name">{newLabel}</span>
          </button>
        </li>
        {people.map((person) => {
          const own = person.id === feed?.viewerId;
          const ready = groups.has(person.id);
          const unread = !own && hasNew(person.id);
          const name = own ? selfLabel : person.name;
          return (
            <li key={person.id}>
              <button
                type="button"
                className="press vv-stories-person"
                title={name}
                aria-haspopup={ready ? "dialog" : undefined}
                aria-label={
                  !ready || own
                    ? name
                    : unread
                      ? tx({
                          ru: `Новая сторис: ${name}`,
                          en: `New story: ${name}`,
                          kk: `Жаңа сторис: ${name}`,
                        })
                      : tx({ ru: `Сторис: ${name}`, en: `Story: ${name}`, kk: `Сторис: ${name}` })
                }
                onClick={(event) => {
                  focus.current = event.currentTarget;
                  watch(person.id);
                }}
              >
                <span
                  className="vv-stories-ring"
                  data-state={unread ? "new" : ready ? "seen" : "idle"}
                >
                  <Avatar person={person} />
                </span>
                <span className="vv-stories-name">{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {failed ? (
        <button type="button" className="vv-stories-retry" onClick={refresh}>
          {tx({
            ru: "Сторис недоступны · Повторить",
            en: "Stories unavailable · Retry",
            kk: "Сторис қолжетімсіз · Қайталау",
          })}
        </button>
      ) : null}

      {compose ? (
        <StoryComposer
          close={() => setCompose(false)}
          published={() => {
            setCompose(false);
            refresh();
          }}
          onCloseAutoFocus={restoreFocus}
        />
      ) : null}
      {reel && current ? (
        <StoryViewer
          clipKey={`${current.id}/${reel.key}`}
          story={current}
          owner={current.author.id === feed?.viewerId}
          index={reel.index}
          previous={
            reel.index > 0
              ? () =>
                  setReel((value) =>
                    value ? { ...value, index: value.index - 1, key: ++sequence.current } : null,
                  )
              : null
          }
          next={() =>
            setReel((value) =>
              value && value.index + 1 < value.stories.length
                ? { ...value, index: value.index + 1, key: ++sequence.current }
                : null,
            )
          }
          count={reel.stories.length}
          close={() => setReel(null)}
          onCloseAutoFocus={restoreFocus}
          onSeen={(id) => {
            request.current?.abort();
            setFeed((value) =>
              value
                ? {
                    ...value,
                    stories: value.stories.map((row) =>
                      row.id === id ? { ...row, seen: true } : row,
                    ),
                  }
                : null,
            );
          }}
          onDeleted={(id) => {
            request.current?.abort();
            setFeed((value) =>
              value ? { ...value, stories: value.stories.filter((row) => row.id !== id) } : null,
            );
            setReel(null);
            refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function useModalBack(close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => pushBackLayer(() => closeRef.current()), []);
}

// Use the browser's decoder before exposing a publish control. No third-party
// URLs are accepted, and every object URL is revoked when no longer needed.
// Re-encode photos from pixels so ordinary uploads don't include camera metadata.
async function checkFile(file: File, signal: AbortSignal): Promise<FileIssue | Blob> {
  const video = VIDEO_MIME.includes(file.type);
  if (!video && !PHOTO_MIME.includes(file.type)) return "format";
  if (!file.size || file.size > (video ? MAX_VIDEO : MAX_PHOTO)) return "size";
  if (signal.aborted) return "decode";
  const url = URL.createObjectURL(file);
  const media = video ? document.createElement("video") : document.createElement("img");
  try {
    return await new Promise<FileIssue | Blob>((resolve) => {
      const abort = () => done("decode");
      const timer = window.setTimeout(abort, 8000);
      const done = (result: FileIssue | Blob) => {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        resolve(result);
      };
      signal.addEventListener("abort", abort, { once: true });
      media.onerror = abort;
      if (media instanceof HTMLVideoElement) {
        media.preload = "metadata";
        media.onloadedmetadata = () => {
          if (!media.videoWidth || !Number.isFinite(media.duration) || media.duration <= 0)
            done("decode");
          else done(media.duration > VIDEO_SECONDS ? "duration" : file);
        };
      } else {
        media.onload = () => {
          if (
            !media.naturalWidth ||
            !media.naturalHeight ||
            media.naturalWidth * media.naturalHeight > 36_000_000
          ) {
            done("decode");
            return;
          }
          void preparePhoto(media).then(
            (blob) => done(blob ?? "decode"),
            () => done("decode"),
          );
        };
      }
      media.src = url;
    });
  } finally {
    media.removeAttribute("src");
    if (media instanceof HTMLVideoElement) media.load();
    URL.revokeObjectURL(url);
  }
}

async function preparePhoto(source: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1440 / Math.max(source.naturalWidth, source.naturalHeight));
  canvas.width = Math.max(1, Math.round(source.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(source.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const capture = (mime: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  try {
    const blob = await capture("image/webp", 0.86);
    if (blob && blob.size <= MAX_PHOTO && PHOTO_MIME.includes(blob.type)) return blob;
    // WebKit can return a PNG when WebP encoding is unavailable. Save huge
    // photographs as JPEG with a dark matte, rather than uploading raw EXIF.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#100e15";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const fallback = await capture("image/jpeg", 0.86);
    return fallback && fallback.size <= MAX_PHOTO && PHOTO_MIME.includes(fallback.type)
      ? fallback
      : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function StoryComposer({
  close,
  published,
  onCloseAutoFocus,
}: {
  close: () => void;
  published: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const tx = useTx();
  const [pick, setPick] = useState<{ file: Blob; url: string; video: boolean } | null>(null);
  const [issue, setIssue] = useState<FileIssue | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const health = useRef<AbortController | null>(null);
  const upload = useRef<AbortController | null>(null);
  const currentUrl = useRef<string | null>(null);
  useModalBack(close);
  useEffect(
    () => () => {
      health.current?.abort();
      upload.current?.abort();
      if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
    },
    [],
  );
  const select = async (file: File) => {
    health.current?.abort();
    const current = new AbortController();
    health.current = current;
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
    currentUrl.current = null;
    setPick(null);
    setIssue(null);
    setChecking(true);
    try {
      const prepared = await checkFile(file, current.signal);
      if (current.signal.aborted) return;
      if (typeof prepared === "string") setIssue(prepared);
      else {
        const url = URL.createObjectURL(prepared);
        currentUrl.current = url;
        setPick({ file: prepared, url, video: VIDEO_MIME.includes(prepared.type) });
      }
    } catch {
      if (!current.signal.aborted) setIssue("decode");
    } finally {
      if (!current.signal.aborted) setChecking(false);
    }
  };
  const submit = async () => {
    if (!pick || upload.current || checking) return;
    const current = new AbortController();
    upload.current = current;
    setIssue(null);
    setSaving(true);
    try {
      const response = await fetch(ROOT, {
        method: "POST",
        headers: { "Content-Type": pick.file.type },
        body: pick.file,
        signal: current.signal,
      });
      if (current.signal.aborted) return;
      if (response.ok) {
        const created = await response.json().catch(() => null);
        if (!current.signal.aborted) {
          if (typeof created?.id === "string") published();
          else setIssue("network");
        }
      } else {
        const body = await response.json().catch(() => null);
        const code = body?.code;
        if (!current.signal.aborted)
          setIssue(
            code === "story_limit"
              ? "limit"
              : response.status === 413
                ? "size"
                : code === "invalid_media"
                  ? "decode"
                  : code === "unsupported_media"
                    ? "format"
                    : "network",
          );
      }
    } catch {
      if (!current.signal.aborted) setIssue("network");
    } finally {
      upload.current = null;
      if (!current.signal.aborted) setSaving(false);
    }
  };
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="vv-story-scrim" />
        <Dialog.Content
          className="vv-sheet vv-story-composer"
          data-no-swipe
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <div className="vv-story-head">
            <div>
              <span className="vv-story-kicker">VVVION</span>
              <Dialog.Title className="vv-story-title">
                {tx({ ru: "Новая сторис", en: "New story", kk: "Жаңа сторис" })}
              </Dialog.Title>
            </div>
            <Dialog.Close
              className="press vv-story-icon"
              aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
            >
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="vv-story-note">
            {tx({
              ru: "Сторис увидят вошедшие участники Круга. Она исчезнет через 24 часа.",
              en: "Signed-in Circle members can see your story. It expires after 24 hours.",
              kk: "Стористі Кругке кірген қатысушылар көреді. Ол 24 сағаттан кейін өшеді.",
            })}
          </Dialog.Description>
          <input
            ref={input}
            type="file"
            accept={FILE_TYPES}
            hidden
            aria-label={tx({ ru: "Файл сторис", en: "Story file", kk: "Сторис файлы" })}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void select(file);
            }}
          />
          {pick ? (
            <div className="vv-story-preview">
              {pick.video ? (
                <video src={pick.url} controls muted playsInline preload="metadata" />
              ) : (
                <img
                  src={pick.url}
                  alt={tx({
                    ru: "Предпросмотр сторис",
                    en: "Story preview",
                    kk: "Стористі алдын ала қарау",
                  })}
                />
              )}
            </div>
          ) : null}
          <button
            className="press vv-story-picker"
            type="button"
            disabled={saving}
            onClick={() => input.current?.click()}
          >
            <ImagePlus size={22} aria-hidden="true" />
            <span>
              <strong>
                {checking
                  ? tx({ ru: "Проверяем файл…", en: "Checking file…", kk: "Файл тексерілуде…" })
                  : pick
                    ? tx({
                        ru: "Выбрать другой файл",
                        en: "Choose another file",
                        kk: "Басқа файл таңдау",
                      })
                    : tx({
                        ru: "Выбрать фото или видео",
                        en: "Choose photo or video",
                        kk: "Фото немесе видео таңдау",
                      })}
              </strong>
              <small>
                {tx({
                  ru: "Видео до 15 сек · Фото до 4 МБ · Видео до 8 МБ",
                  en: "Up to 15s · Photo up to 4 MB · Video up to 8 MB",
                  kk: "Видео: 15 сек · Фото: 4 МБ дейін · Видео: 8 МБ дейін",
                })}
              </small>
            </span>
          </button>
          {issue ? (
            <p className="vv-story-error" role="alert">
              {showIssue(issue, tx)}
            </p>
          ) : null}
          <button
            type="button"
            className="press vv-story-primary"
            disabled={!pick || saving || checking}
            onClick={() => void submit()}
          >
            {saving
              ? tx({ ru: "Публикуем…", en: "Publishing…", kk: "Жариялануда…" })
              : tx({ ru: "Опубликовать", en: "Publish", kk: "Жариялау" })}
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type StoryViewerProps = {
  clipKey: string;
  story: Story;
  owner: boolean;
  index: number;
  count: number;
  previous: (() => void) | null;
  next: () => void;
  close: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onSeen: (id: string) => void;
  onDeleted: (id: string) => void;
};

function StoryViewer({ clipKey, onCloseAutoFocus, ...props }: StoryViewerProps) {
  const closeButton = useRef<HTMLButtonElement | null>(null);
  useModalBack(props.close);
  // Keep the focus trap mounted across stories; only media state is reset.
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="vv-story-scrim vv-story-scrim--dark" />
        <Dialog.Content
          className="vv-story-viewer"
          data-no-swipe
          data-story-id={props.story.id}
          onCloseAutoFocus={onCloseAutoFocus}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            closeButton.current?.focus();
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <StoryClip {...props} key={clipKey} closeButton={closeButton} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function StoryClip({
  story,
  owner,
  index,
  count,
  previous,
  next,
  close,
  onSeen,
  onDeleted,
  closeButton,
}: Omit<StoryViewerProps, "clipKey" | "onCloseAutoFocus"> & {
  closeButton: React.RefObject<HTMLButtonElement | null>;
}) {
  const tx = useTx();
  const video = useRef<HTMLVideoElement | null>(null);
  const elapsed = useRef(0);
  const advanced = useRef(false);
  const nextRef = useRef(next);
  const seenRef = useRef(onSeen);
  const sentView = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [played, setPlayed] = useState(false);
  const [error, setError] = useState(false);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [blocked, setBlocked] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [statsOpen, setStatsOpen] = useState(false);
  const [stats, setStats] = useState<ViewerStats | null>(null);
  const [statsError, setStatsError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const isVideo = story.kind === "video";
  const file = path(story);
  const running = !paused && !blocked && !hidden && !statsOpen && !confirmDelete && !error;

  useEffect(() => {
    nextRef.current = next;
    seenRef.current = onSeen;
  }, [next, onSeen]);
  const advance = useCallback(() => {
    if (advanced.current) return;
    advanced.current = true;
    nextRef.current();
  }, []);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  useEffect(() => {
    if (ready || error) return;
    const timer = window.setTimeout(() => setError(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [ready, error]);

  useEffect(() => {
    if (isVideo || !ready || !running) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      // Do not accumulate time spent in a background tab.
      if (!document.hidden) elapsed.current += Math.min(250, now - last);
      last = now;
      const percent = Math.min(100, (elapsed.current / PHOTO_MS) * 100);
      setProgress(percent);
      if (percent >= 100) advance();
    }, 100);
    return () => window.clearInterval(timer);
  }, [isVideo, ready, running, advance]);

  useEffect(() => {
    const node = video.current;
    if (!node || error) return;
    if (!running) {
      node.pause();
      return;
    }
    let live = true;
    void node.play().catch(() => {
      if (live) setBlocked(true);
    });
    return () => {
      live = false;
      node.pause();
    };
  }, [running, error]);

  // De-duplicate locally and on the server. Failed/aborted media, self previews,
  // and media left decoded in a hidden page do not count as views.
  useEffect(() => {
    if (!ready || error || owner || hidden || sentView.current || (isVideo && !played)) return;
    const current = new AbortController();
    let completed = false;
    const timer = window.setTimeout(() => {
      if (document.hidden) return;
      sentView.current = true;
      void fetch(`${file}/view`, { method: "POST", signal: current.signal })
        .then((response) => {
          if (response.ok && !current.signal.aborted) {
            completed = true;
            seenRef.current(story.id);
          }
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      window.clearTimeout(timer);
      current.abort();
      if (!completed) sentView.current = false;
    };
  }, [ready, error, owner, hidden, isVideo, played, file, story.id]);

  useEffect(() => {
    if (!statsOpen || !owner) return;
    const current = new AbortController();
    void fetch(`${file}/views`, { signal: current.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw Error("stats");
        const data: ViewerStats = await response.json();
        if (!current.signal.aborted) {
          setStats(data);
          setStatsError(false);
        }
      })
      .catch(() => {
        if (!current.signal.aborted) setStatsError(true);
      });
    return () => current.abort();
  }, [statsOpen, owner, file]);
  useEffect(() => () => operation.current?.abort(), []);

  const remove = async () => {
    if (!owner || operation.current) return;
    const current = new AbortController();
    operation.current = current;
    setDeleting(true);
    setDeleteError(false);
    try {
      const response = await fetch(file, { method: "DELETE", signal: current.signal });
      if (current.signal.aborted) return;
      if (response.ok) onDeleted(story.id);
      else setDeleteError(true);
    } catch {
      if (!current.signal.aborted) setDeleteError(true);
    } finally {
      operation.current = null;
      if (!current.signal.aborted) setDeleting(false);
    }
  };
  const togglePlay = () => {
    if (blocked) {
      if (!hidden && !error) {
        // In browsers that reject autoplay, retry directly inside the gesture.
        void video.current
          ?.play()
          .then(() => {
            setBlocked(false);
            setPaused(false);
          })
          .catch(() => undefined);
      }
    } else setPaused((value) => !value);
  };
  const step = (forward: boolean) => {
    if (deleting) return;
    if (forward) advance();
    else previous?.();
    requestAnimationFrame(() => closeButton.current?.focus());
  };
  const pauseLabel = running
    ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" })
    : tx({ ru: "Воспроизвести", en: "Play", kk: "Ойнату" });
  const progressLabel = tx({ ru: "Ход просмотра", en: "Story progress", kk: "Сторис барысы" });
  const closeLabel = tx({ ru: "Закрыть", en: "Close", kk: "Жабу" });
  const previousLabel = tx({ ru: "Предыдущая сторис", en: "Previous story", kk: "Алдыңғы сторис" });
  const nextLabel = tx({ ru: "Следующая сторис", en: "Next story", kk: "Келесі сторис" });
  const title = tx({
    ru: `Сторис: ${story.author.name}`,
    en: `Story: ${story.author.name}`,
    kk: `Сторис: ${story.author.name}`,
  });
  const deleteLabel = tx({ ru: "Удалить сторис", en: "Delete story", kk: "Стористі жою" });
  const cancelLabel = tx({ ru: "Отмена", en: "Cancel", kk: "Болдырмау" });

  return (
    <div
      className="vv-story-frame"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          step(event.key === "ArrowRight");
        }
      }}
    >
      <header className="vv-story-head vv-story-view-head">
        <div className="vv-story-author">
          <Avatar person={story.author} size={38} />
          <div className="vv-story-author-text">
            <Dialog.Title className="vv-story-author-name">{story.author.name}</Dialog.Title>
            <Dialog.Description className="vv-story-view-count">
              {index + 1} / {count}
            </Dialog.Description>
          </div>
        </div>
        {isVideo && !error ? (
          <button
            type="button"
            className="press vv-story-icon"
            aria-pressed={!muted}
            aria-label={
              muted
                ? tx({ ru: "Включить звук", en: "Unmute", kk: "Дыбысты қосу" })
                : tx({ ru: "Выключить звук", en: "Mute", kk: "Дыбысты өшіру" })
            }
            onClick={() => setMuted((value) => !value)}
          >
            {muted ? (
              <VolumeX size={19} aria-hidden="true" />
            ) : (
              <Volume2 size={19} aria-hidden="true" />
            )}
          </button>
        ) : null}
        <button
          ref={closeButton}
          type="button"
          className="press vv-story-icon"
          aria-label={closeLabel}
          onClick={close}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>

      <div className="vv-story-media">
        {error ? (
          <p className="vv-story-media-status" role="status">
            {tx({
              ru: "Сторис недоступна. Перейди к следующей.",
              en: "This story is unavailable. Try the next one.",
              kk: "Сторис қолжетімсіз. Келесі сториске өтіңіз.",
            })}
          </p>
        ) : isVideo ? (
          <video
            ref={video}
            src={file}
            muted={muted}
            playsInline
            preload="metadata"
            aria-label={title}
            onLoadedMetadata={() => setReady(true)}
            onError={() => setError(true)}
            onPlaying={() => {
              setReady(true);
              setPlayed(true);
            }}
            onTimeUpdate={(event) => {
              const node = event.currentTarget;
              const duration = Number.isFinite(node.duration)
                ? Math.min(node.duration, VIDEO_SECONDS)
                : VIDEO_SECONDS;
              if (duration <= 0) return;
              const percent = Math.min(100, (node.currentTime / duration) * 100);
              setProgress(percent);
              if (percent >= 100) {
                node.pause();
                advance();
              }
            }}
            onEnded={advance}
          />
        ) : (
          <img
            src={file}
            alt={title}
            onLoad={() => setReady(true)}
            onError={() => setError(true)}
          />
        )}
        {!ready && !error ? (
          <p className="vv-story-media-status" role="status">
            {tx({ ru: "Загружаем сторис…", en: "Loading story…", kk: "Сторис жүктелуде…" })}
          </p>
        ) : null}
        {blocked && !error ? (
          <button type="button" className="press vv-story-media-play" onClick={togglePlay}>
            <Play size={18} aria-hidden="true" />
            {pauseLabel}
          </button>
        ) : null}
      </div>

      <footer className="vv-story-foot">
        {owner && (statsOpen || confirmDelete) ? (
          <div className="vv-story-owner-panel">
            {statsOpen ? (
              <>
                <p className="vv-story-owner-label" role="status">
                  {statsError
                    ? tx({
                        ru: "Не удалось загрузить просмотры",
                        en: "Could not load views",
                        kk: "Қаралымдарды жүктеу мүмкін болмады",
                      })
                    : stats
                      ? tx({
                          ru: `Уникальные просмотры: ${stats.count}`,
                          en: `Unique views: ${stats.count}`,
                          kk: `Бірегей қаралымдар: ${stats.count}`,
                        })
                      : tx({
                          ru: "Загружаем просмотры…",
                          en: "Loading views…",
                          kk: "Қаралымдар жүктелуде…",
                        })}
                </p>
                {stats?.recent.length ? (
                  <ul className="vv-story-viewers">
                    {stats.recent.map((person) => (
                      <li key={person.id}>
                        <Avatar person={person} size={26} />
                        <span>{person.name}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <>
                <p className="vv-story-owner-label">
                  {tx({
                    ru: "Удалить эту сторис у всех?",
                    en: "Delete this story for everyone?",
                    kk: "Бұл стористі барлығы үшін жою керек пе?",
                  })}
                </p>
                {deleteError ? (
                  <p role="alert" className="vv-story-error">
                    {tx({
                      ru: "Не удалось удалить сторис.",
                      en: "Could not delete the story.",
                      kk: "Стористі жою мүмкін болмады.",
                    })}
                  </p>
                ) : null}
                <div className="vv-story-owner-actions">
                  <button
                    type="button"
                    className="press vv-story-action"
                    disabled={deleting}
                    onClick={() => {
                      setConfirmDelete(false);
                      setDeleteError(false);
                    }}
                  >
                    {cancelLabel}
                  </button>
                  <button
                    type="button"
                    className="press vv-story-action vv-story-action--danger"
                    disabled={deleting}
                    onClick={() => void remove()}
                  >
                    {tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
        <progress
          className="vv-story-progress"
          max={100}
          value={progress}
          aria-label={progressLabel}
        />
        <div className="vv-story-controls">
          <button
            type="button"
            className="press vv-story-icon"
            aria-label={previousLabel}
            disabled={!previous || deleting}
            onClick={() => step(false)}
          >
            <ChevronLeft size={21} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="press vv-story-icon"
            aria-label={pauseLabel}
            disabled={error || statsOpen || confirmDelete}
            onClick={togglePlay}
          >
            {running ? (
              <Pause size={19} aria-hidden="true" />
            ) : (
              <Play size={19} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="press vv-story-icon"
            aria-label={
              index + 1 < count
                ? nextLabel
                : tx({ ru: "Завершить просмотр", en: "Finish viewing", kk: "Қарауды аяқтау" })
            }
            disabled={deleting}
            onClick={() => step(true)}
          >
            <ChevronRight size={21} aria-hidden="true" />
          </button>
          {owner ? <div className="vv-story-control-spacer" /> : null}
          {owner ? (
            <button
              className="press vv-story-action"
              type="button"
              aria-pressed={statsOpen}
              disabled={deleting}
              onClick={() => {
                setConfirmDelete(false);
                setStatsOpen((value) => !value);
              }}
            >
              <Eye size={17} aria-hidden="true" />
              {tx({ ru: "Просмотры", en: "Views", kk: "Қаралымдар" })}
            </button>
          ) : null}
          {owner ? (
            <button
              className="press vv-story-icon"
              type="button"
              aria-label={deleteLabel}
              aria-pressed={confirmDelete}
              disabled={deleting}
              onClick={() => {
                setStatsOpen(false);
                setDeleteError(false);
                setConfirmDelete((value) => !value);
              }}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
