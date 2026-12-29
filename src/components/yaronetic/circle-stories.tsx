import { editable, editPhoto } from "@/lib/photo/edit";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ImagePlus,
  Link2,
  MessageCircle,
  Send,
  Share2,
  Pause,
  Play,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { pushBackLayer } from "@/lib/app-back";
import { appHas, shareOut } from "@/lib/app-bridge";
import { copyText } from "@/lib/copy-text";
import { previewPathPrefix } from "@/lib/preview-path-prefix";
import { FaceBadges } from "@/components/yaronetic/person-face";
import { useTx } from "@/lib/lang";
import {
  STORY_CLIENT_TIMEOUT_MS,
  STORY_MAX_BYTES,
  STORY_MAX_MIB,
  STORY_VIDEO_SECONDS as VIDEO_SECONDS,
} from "@/lib/social/circle-story-limits";
import "./circle-stories.css";

const ROOT = "/api/circle/stories";
const PHOTO_MS = 5000;
const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_MIME = ["video/mp4", "video/webm"];
const FILE_TYPES = [...PHOTO_MIME, ...VIDEO_MIME].join(",");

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
type FileIssue =
  | "format"
  | "size"
  | "duration"
  | "decode"
  | "limit"
  | "network"
  | "session"
  | "permission"
  | "unavailable"
  | "timeout"
  | "slow";
type LinkProps = {
  linkedId?: string;
  onDismissLink?: () => void;
  onReply?: (roomId: string) => void;
};
type LinkResult =
  | { state: "available"; story: Story; viewerId: string }
  | { state: "expired" | "unavailable" | "loading" | "session" | "network" };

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
        ru: `Фото и видео должны быть не больше ${STORY_MAX_MIB} МБ.`,
        en: `Photos and videos can be up to ${STORY_MAX_MIB} MB each.`,
        kk: `Фото мен видеоның әрқайсысы ${STORY_MAX_MIB} МБ-тан аспауы керек.`,
      });
    case "duration":
      return tx({
        ru: "Обрежь видео до 2 минут и попробуй ещё раз.",
        en: "Trim the video to two minutes and try again.",
        kk: "Видеоны 2 минутқа дейін қысқартып, қайталап көріңіз.",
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
    case "session":
      return tx({
        ru: "Сессия закончилась. Войди снова, чтобы опубликовать сторис.",
        en: "Your session expired. Sign in again to publish.",
        kk: "Сессия аяқталды. Сторис жариялау үшін қайта кіріңіз.",
      });
    case "permission":
      return tx({
        ru: "Сейчас публикация недоступна для этого аккаунта.",
        en: "This account cannot publish stories right now.",
        kk: "Бұл аккаунт қазір сторис жариялай алмайды.",
      });
    case "unavailable":
      return tx({
        ru: "Сервис сторис временно недоступен. Файл остался выбранным, попробуй позже.",
        en: "Stories are temporarily unavailable. Your file is still selected; try again later.",
        kk: "Сторис уақытша қолжетімсіз. Файл таңдалған күйде қалды, кейінірек қайталаңыз.",
      });
    case "timeout":
      return tx({
        ru: "Загрузка заняла слишком много времени. Проверь интернет, прежде чем повторить.",
        en: "The upload took too long. Check your connection before retrying.",
        kk: "Жүктеу тым ұзақ болды. Қайталар алдында интернетті тексеріңіз.",
      });
    case "slow":
      return tx({
        ru: "Слишком много попыток. Подожди немного и повтори.",
        en: "Too many attempts. Wait a moment and retry.",
        kk: "Әрекеттер тым көп. Біраз күтіп, қайталаңыз.",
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
  account,
  ...links
}: {
  friends: readonly StoryFriend[];
  onFriend: (id: string) => void;
  accountId?: string;
  account?: StoryFriend;
} & LinkProps) {
  // Keyed state: never retain the previous account's stories or open dialog.
  return (
    <StoryStrip key={accountId ?? "active"} friends={friends} onFriend={onFriend} account={account} {...links} />
  );
}

function StoryStrip({
  friends,
  onFriend,
  account,
  linkedId,
  onDismissLink,
  onReply,
}: {
  friends: readonly StoryFriend[];
  onFriend: (id: string) => void;
  account?: StoryFriend;
} & LinkProps) {
  const tx = useTx();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [compose, setCompose] = useState(false);
  const [reel, setReel] = useState<Reel | null>(null);
  const request = useRef<AbortController | null>(null);
  const focus = useRef<HTMLButtonElement | null>(null);
  const addButton = useRef<HTMLButtonElement | null>(null);
  const sequence = useRef(0);
  const upload = useRef<XMLHttpRequest | null>(null);
  const retryFile = useRef<Blob | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadIssue, setUploadIssue] = useState<FileIssue | null>(null);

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

  useEffect(() => () => {
    const active = upload.current;
    upload.current = null;
    active?.abort();
  }, []);

  const publish = (file: Blob) => {
    if (upload.current) return;
    const job = new XMLHttpRequest();
    upload.current = job;
    retryFile.current = file;
    setUploadIssue(null);
    setUploadProgress(0);
    setCompose(false);
    const finish = (issue: FileIssue | null) => {
      if (upload.current !== job) return;
      upload.current = null;
      setUploadProgress(null);
      setUploadIssue(issue);
      if (!issue) {
        retryFile.current = null;
        refresh();
      }
    };
    job.open("POST", ROOT);
    job.timeout = STORY_CLIENT_TIMEOUT_MS;
    job.responseType = "json";
    job.setRequestHeader("Content-Type", file.type);
    job.upload.onprogress = (event) => {
      if (upload.current === job && event.lengthComputable && event.total > 0)
        setUploadProgress(Math.min(99, Math.floor((event.loaded / event.total) * 100)));
    };
    job.upload.onload = () => {
      if (upload.current === job) setUploadProgress(100);
    };
    job.onload = () => finish(job.status >= 200 && job.status < 300
      ? null : uploadProblem(job.status, job.response?.code));
    job.ontimeout = () => finish("timeout");
    job.onerror = () => finish("network");
    job.onabort = () => finish("network");
    try { job.send(file); } catch { finish("network"); }
  };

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
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id),
    );
  const viewerId = feed?.viewerId ?? account?.id;
  const self = (viewerId ? groups.get(viewerId)?.[0]?.author : undefined)
    ?? (uploadProgress !== null || uploadIssue ? account : undefined);
  const hasNew = (id: string) => groups.get(id)?.some((row) => !row.seen) ?? false;
  const friendIds = new Set(friends.map((friend) => friend.id));
  const withStories = Array.from(groups.values()).filter((rows) => rows[0].author.id !== viewerId)
    .sort((a, b) => Date.parse(b[0].createdAt) - Date.parse(a[0].createdAt) || b[0].id.localeCompare(a[0].id));
  const people = [
    ...(self ? [self] : []),
    ...withStories.map((rows) => rows[0].author),
    ...friends.filter((friend) => friend.id !== viewerId && !groups.has(friend.id)),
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
    setReel({ stories: rows, index: 0, key: ++sequence.current });
  };
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    (focus.current?.isConnected ? focus.current : addButton.current)?.focus();
  };
  const newLabel = tx({ ru: "Добавить", en: "Add", kk: "Қосу" });
  const selfLabel = tx({ ru: "Моя сторис", en: "My story", kk: "Менің сторисім" });
  const noteSeen = (id: string) => {
    request.current?.abort();
    setFeed((value) =>
      value
        ? {
            ...value,
            stories: value.stories.map((row) => (row.id === id ? { ...row, seen: true } : row)),
          }
        : null,
    );
  };
  const noteDeleted = (id: string) => {
    request.current?.abort();
    setFeed((value) =>
      value ? { ...value, stories: value.stories.filter((row) => row.id !== id) } : null,
    );
    setReel(null);
    refresh();
  };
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
            disabled={uploadProgress !== null}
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
          const own = person.id === viewerId;
          const ready = groups.has(person.id);
          const unread = !own && hasNew(person.id);
          const loading = own ? uploadProgress : null;
          const name = loading !== null
            ? loading === 100
              ? tx({ ru: "Публикуем…", en: "Publishing…", kk: "Жариялануда…" })
              : `${loading}%`
            : own ? selfLabel : person.name;
          return (
            <li key={person.id}>
              <button
                type="button"
                className="press vv-stories-person"
                title={name}
                aria-haspopup={ready ? "dialog" : undefined}
                disabled={own && !ready}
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
                  data-state={loading !== null ? "upload" : unread ? "new" : ready ? "seen" : "idle"}
                  style={loading !== null ? { "--story-upload-progress": `${loading}%` } as CSSProperties : undefined}
                  role={loading !== null ? "progressbar" : undefined}
                  aria-label={loading !== null ? tx({ ru: "Загрузка сторис", en: "Story upload", kk: "Сторис жүктеу" }) : undefined}
                  aria-valuenow={loading ?? undefined}
                >
                  <Avatar person={person} />
                  <FaceBadges userId={person.id} size={42} />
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

      {uploadIssue ? (
        <div className="vv-story-upload-error">
          <p role="alert">{showIssue(uploadIssue, tx)}</p>
          <button type="button" className="vv-stories-retry" onClick={() => {
            if (retryFile.current) publish(retryFile.current);
          }}>{tx({ ru: "Повторить загрузку", en: "Retry upload", kk: "Қайта жүктеу" })}</button>
          <button type="button" className="vv-stories-retry" onClick={() => {
            retryFile.current = null;
            setUploadIssue(null);
          }}>{tx({ ru: "Закрыть", en: "Dismiss", kk: "Жабу" })}</button>
        </div>
      ) : null}
      {compose ? (
        <StoryComposer
          close={() => setCompose(false)}
          publish={publish}
          onCloseAutoFocus={restoreFocus}
        />
      ) : null}
      {linkedId && onDismissLink ? (
        <LinkedStory
          id={linkedId}
          key={linkedId}
          close={onDismissLink}
          friendIds={friendIds}
          onCloseAutoFocus={restoreFocus}
          onSeen={noteSeen}
          onDeleted={(id) => {
            noteDeleted(id);
            onDismissLink();
          }}
          onReply={onReply}
        />
      ) : reel && current ? (
        <StoryViewer
          clipKey={`${current.id}/${reel.key}`}
          story={current}
          owner={current.author.id === feed?.viewerId}
          canReply={friendIds.has(current.author.id)}
          onReply={(id) => {
            setReel(null);
            onReply?.(id);
          }}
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
          onSeen={noteSeen}
          onDeleted={noteDeleted}
        />
      ) : null}
    </section>
  );
}

function LinkedStory({
  id,
  close,
  friendIds,
  onCloseAutoFocus,
  onSeen,
  onDeleted,
  onReply,
}: {
  id: string;
  close: () => void;
  friendIds: ReadonlySet<string>;
  onCloseAutoFocus: (event: Event) => void;
  onSeen: (id: string) => void;
  onDeleted: (id: string) => void;
  onReply?: (roomId: string) => void;
}) {
  const tx = useTx();
  const [state, setState] = useState<LinkResult>({ state: "loading" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const job = new AbortController();
    const timeout = window.setTimeout(() => job.abort("timeout"), 8000);
    setState({ state: "loading" });
    void fetch(`${ROOT}/${encodeURIComponent(id)}/status`, {
      cache: "no-store",
      signal: job.signal,
    })
      .then(async (response) => {
        if (job.signal.aborted) return;
        if (response.status === 401) {
          setState({ state: "session" });
          return;
        }
        if (response.status === 403 || response.status === 404) {
          setState({ state: "unavailable" });
          return;
        }
        if (!response.ok) throw Error("story status");
        const data: LinkResult = await response.json();
        if (job.signal.aborted) return;
        if (
          data.state === "available" &&
          data.story?.id === id &&
          typeof data.viewerId === "string"
        ) {
          setState(Date.parse(data.story.expiresAt) > Date.now() ? data : { state: "expired" });
        } else if (data.state === "expired") setState(data);
        else setState({ state: "unavailable" });
      })
      .catch(() => {
        if (!job.signal.aborted || job.signal.reason === "timeout") setState({ state: "network" });
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      job.abort();
    };
  }, [id, version]);
  if (state.state === "available") {
    return (
      <StoryViewer
        clipKey={id}
        story={state.story}
        owner={state.story.author.id === state.viewerId}
        canReply={friendIds.has(state.story.author.id)}
        onReply={onReply}
        index={0}
        count={1}
        previous={null}
        next={close}
        close={close}
        onCloseAutoFocus={onCloseAutoFocus}
        onSeen={onSeen}
        onDeleted={onDeleted}
      />
    );
  }
  const copy =
    state.state === "expired"
      ? tx({ ru: "У сторис истёк срок", en: "This story expired", kk: "Сторис мерзімі аяқталды" })
      : state.state === "loading"
        ? tx({ ru: "Загружаем сторис…", en: "Loading story…", kk: "Сторис жүктелуде…" })
        : state.state === "unavailable"
          ? tx({ ru: "Сторис истекла или недоступна", en: "Story expired or unavailable", kk: "Сторис мерзімі өтті немесе қолжетімсіз" })
          : tx({ ru: "Сторис недоступна", en: "Story unavailable", kk: "Сторис қолжетімсіз" });
  const description =
    state.state === "expired"
      ? tx({
          ru: "Сторис видна только 24 часа после публикации.",
          en: "Stories are available for only 24 hours after publishing.",
          kk: "Сторис жарияланғаннан кейін 24 сағат қана қолжетімді.",
        })
      : state.state === "session"
        ? tx({
            ru: "Войди в Круг, чтобы смотреть сторис.",
            en: "Sign in to Circle to view stories.",
            kk: "Стористі көру үшін Кругке кіріңіз.",
          })
        : state.state === "unavailable"
          ? tx({
              ru: "Эта сторис удалена или недоступна для твоего аккаунта.",
              en: "This story was removed or isn't available to your account.",
              kk: "Бұл сторис жойылған немесе аккаунтыңызға қолжетімсіз.",
            })
          : state.state === "network"
            ? tx({
                ru: "Не удалось загрузить сторис. Проверь подключение.",
                en: "Couldn't load this story. Check your connection.",
                kk: "Стористі жүктеу мүмкін болмады. Интернетті тексеріңіз.",
              })
            : undefined;
  return (
    <StoryLinkNotice
      title={copy}
      description={description}
      close={close}
      onCloseAutoFocus={onCloseAutoFocus}
      retry={state.state === "network" ? () => setVersion((value) => value + 1) : undefined}
    />
  );
}

export function PublicCircleStory({ id }: { id: string }) {
  const tx = useTx();
  const [view, setView] = useState<{ story: Story; media: string } | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "closed" | "open">("loading");
  useEffect(() => {
    const request = new AbortController();
    const token = location.hash.slice(1);
    if (!/^[a-zA-Z0-9._-]{24,512}$/.test(token)) {
      setState("missing");
      return;
    }
    const endpoint = `${ROOT}/${encodeURIComponent(id)}/share?token=${encodeURIComponent(token)}`;
    const timeout = window.setTimeout(() => request.abort("timeout"), 10_000);
    void fetch(endpoint, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: request.signal })
      .then(async (res) => {
        if (!res.ok) throw Error("story unavailable");
        const value = await res.json();
        if (value.state !== "available" || value.story?.id !== id ||
          !(Date.parse(value.story.expiresAt) > Date.now())) throw Error("story expired");
        if (!request.signal.aborted) {
          setView({ story: value.story, media: endpoint + "&view=media" });
          setState("open");
        }
      })
      .catch(() => {
        if (!request.signal.aborted || request.signal.reason === "timeout") setState("missing");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      request.abort();
    };
  }, [id]);
  const close = () => setState("closed");
  const available = Boolean(view && Date.parse(view.story.expiresAt) > Date.now());
  return (
    <main className="vv-story-public-page">
      <p>VVVION</p>
      <h1>{state === "loading" ? tx({ ru: "Загружаем сторис…", en: "Loading story…", kk: "Сторис жүктелуде…" })
        : !available ? tx({ ru: "Сторис истекла или недоступна", en: "Story expired or unavailable", kk: "Сторис мерзімі өтті немесе қолжетімсіз" })
        : tx({ ru: "Публичная сторис", en: "Public story", kk: "Жария сторис" })}</h1>
      {state === "closed" && available ? <button className="vv-story-primary" type="button" onClick={() => setState("open")}>
        {tx({ ru: "Смотреть снова", en: "Watch again", kk: "Қайта көру" })}
      </button> : null}
      {state === "open" && available && view ? <StoryViewer
        story={view.story} publicMedia={view.media} clipKey={id}
        owner={false} index={0} count={1} previous={null} next={close} close={close}
        onCloseAutoFocus={() => undefined} onSeen={() => undefined} onDeleted={() => undefined}
      /> : null}
    </main>
  );
}

function StoryLinkNotice({
  title,
  description,
  close,
  onCloseAutoFocus,
  retry,
}: {
  title: string;
  description?: string;
  close: () => void;
  onCloseAutoFocus: (event: Event) => void;
  retry?: () => void;
}) {
  const tx = useTx();
  useModalBack(close);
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
            <Dialog.Title className="vv-story-title">{title}</Dialog.Title>
            <Dialog.Close
              className="press vv-story-icon"
              aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
            >
              <X size={20} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <Dialog.Description className={description ? "vv-story-note" : "sr-only"}>
            {description ?? title}
          </Dialog.Description>
          {retry ? (
            <button type="button" className="press vv-story-primary" onClick={retry}>
              {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
            </button>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
  if (!file.size || file.size > STORY_MAX_BYTES) return "size";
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
    if (blob && blob.size <= STORY_MAX_BYTES && PHOTO_MIME.includes(blob.type)) return blob;
    // WebKit can return a PNG when WebP encoding is unavailable. Save huge
    // photographs as JPEG with a dark matte, rather than uploading raw EXIF.
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#100e15";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const fallback = await capture("image/jpeg", 0.86);
    return fallback && fallback.size <= STORY_MAX_BYTES && PHOTO_MIME.includes(fallback.type)
      ? fallback
      : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function uploadProblem(status: number, code: unknown): FileIssue {
  if (code === "story_limit") return "limit";
  if (status === 401) return "session";
  if (status === 403) return "permission";
  if (status === 413 || code === "too_large") return "size";
  if (status === 415 || code === "unsupported_media") return "format";
  if (status === 408) return "timeout";
  if (status === 429) return "slow";
  if (status >= 500) return "unavailable";
  if (code === "invalid_duration" || code === "video_too_long") return "duration";
  if (code === "invalid_media") return "decode";
  return "network";
}

function StoryComposer({
  close,
  publish,
  onCloseAutoFocus,
}: {
  close: () => void;
  publish: (file: Blob) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const tx = useTx();
  const [pick, setPick] = useState<{ file: Blob; url: string; video: boolean } | null>(null);
  const [issue, setIssue] = useState<FileIssue | null>(null);
  const [checking, setChecking] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const health = useRef<AbortController | null>(null);
  const currentUrl = useRef<string | null>(null);
  useModalBack(close);
  useEffect(
    () => () => {
      health.current?.abort();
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
              ru: "Сторис видна в Круге и удаляется через 24 часа. Публичную ссылку можно создать отдельно.",
              en: "Your Circle story is deleted after 24 hours. You can create a public link separately.",
              kk: "Сторис Кругте көрінеді және 24 сағаттан кейін жойылады. Жария сілтемені бөлек жасауға болады.",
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
              if (file) void (editable(file) ? editPhoto(file, { most: 2_160 }) : Promise.resolve(file)).then((ready) => { if (ready) void select(ready); });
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
                  ru: `Фото и видео до ${STORY_MAX_MIB} МБ · Видео до ${VIDEO_SECONDS} сек`,
                  en: `Photos and videos up to ${STORY_MAX_MIB} MB · Videos up to ${VIDEO_SECONDS}s`,
                  kk: `Фото мен видео ${STORY_MAX_MIB} МБ-қа дейін · Видео ${VIDEO_SECONDS} сек-қа дейін`,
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
            disabled={!pick || checking}
            onClick={() => { if (pick && !checking) publish(pick.file); }}
          >
            {tx({ ru: "Опубликовать", en: "Publish", kk: "Жариялау" })}
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type StoryViewerProps = {
  publicMedia?: string;
  clipKey: string;
  story: Story;
  owner: boolean;
  canReply?: boolean;
  onReply?: (roomId: string) => void;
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
  publicMedia,
  owner,
  canReply,
  onReply,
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
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState<null | "forbidden" | "gone" | "rate" | "network">(
    null,
  );
  const [replySaving, setReplySaving] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);
  const shareRequest = useRef<AbortController | null>(null);
  const publicLink = useRef("");
  const replyInput = useRef<HTMLTextAreaElement | null>(null);
  const replyRequest = useRef<AbortController | null>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const isVideo = story.kind === "video";
  const file = path(story);
  const running =
    !paused &&
    !blocked &&
    !hidden &&
    !statsOpen &&
    !confirmDelete &&
    !replyOpen &&
    !shareLink &&
    !sharing &&
    !error;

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
    const remaining = Date.parse(story.expiresAt) - Date.now();
    const timer = window.setTimeout(advance, Math.max(0, Math.min(remaining, 86_400_000)));
    return () => window.clearTimeout(timer);
  }, [advance, story.expiresAt]);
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
    if (publicMedia || !ready || error || owner || hidden || sentView.current || (isVideo && !played)) return;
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
  }, [ready, error, owner, hidden, isVideo, played, file, story.id, publicMedia]);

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

  useEffect(() => () => replyRequest.current?.abort(), []);
  useEffect(() => {
    if (replyOpen) replyInput.current?.focus();
  }, [replyOpen]);

  useEffect(() => () => shareRequest.current?.abort(), []);

  async function prepareLink(): Promise<string> {
    const prefix = previewPathPrefix(location.hostname, location.pathname) ?? "";
    if (!owner) {
      const url = new URL(`${prefix}/`, location.origin);
      url.searchParams.set("place", "chat");
      url.searchParams.set("story", story.id);
      return url.href;
    }
    if (publicLink.current) return publicLink.current;
    if (shareRequest.current) throw new Error("Share already preparing");
    const job = new AbortController();
    const timeout = window.setTimeout(() => job.abort(), 10_000);
    shareRequest.current = job;
    try {
      const response = await fetch(`${file}/share`, { method: "POST", signal: job.signal });
      if (!response.ok) throw new Error("Public link unavailable");
      const value = await response.json();
      if (typeof value.token !== "string" || !/^[a-zA-Z0-9._-]{24,512}$/.test(value.token))
        throw new Error("Invalid public token");
      const url = new URL(`${prefix}/story/${encodeURIComponent(story.id)}`, location.origin);
      url.hash = value.token;
      publicLink.current = url.href;
      return url.href;
    } finally {
      shareRequest.current = null;
      window.clearTimeout(timeout);
    }
  }

  async function shareStory(native = false) {
    if (sharing || publicMedia) return;
    setPaused(true);
    setSharing(true);
    setShareError(false);
    let url: string | undefined;
    try {
      url = await prepareLink();
      if (native) {
        const result = await shareOut({ title, url });
        if (result === "copy") setCopied(true);
      } else {
        const ok = await copyText(url, { notify: false });
        setCopied(ok);
        setShareLink(ok ? "" : url);
      }
    } catch {
      if (url) setShareLink(url);
      else setShareError(true);
    } finally {
      setSharing(false);
    }
  }

  async function sendReply() {
    const body = replyText.trim();
    if (!body || body.length > 3900 || !canReply || owner || !onReply || replyRequest.current)
      return;
    const current = new AbortController();
    const timeout = window.setTimeout(() => current.abort("timeout"), 15_000);
    replyRequest.current = current;
    setReplyError(null);
    setReplySaving(true);
    try {
      const response = await fetch(`${file}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
        signal: current.signal,
      });
      if (current.signal.aborted) return;
      if (!response.ok) {
        setReplyError(
          response.status === 403
            ? "forbidden"
            : response.status === 404 || response.status === 410
              ? "gone"
              : response.status === 429
                ? "rate"
                : "network",
        );
        return;
      }
      const result = await response.json();
      if (!current.signal.aborted && typeof result.roomId === "string" && result.roomId)
        onReply(result.roomId);
      else if (!current.signal.aborted) setReplyError("network");
    } catch {
      if (!current.signal.aborted || current.signal.reason === "timeout") setReplyError("network");
    } finally {
      window.clearTimeout(timeout);
      replyRequest.current = null;
      if (!current.signal.aborted || current.signal.reason === "timeout") setReplySaving(false);
    }
  }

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
    if (deleting || replySaving) return;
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
        if ((event.target as Element).closest("textarea,input")) return;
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
        {owner && (appHas("share") || typeof navigator.share === "function") ? (
          <button
            type="button"
            className="press vv-story-icon"
            disabled={error || replySaving}
            aria-label={tx({ ru: "Поделиться публично", en: "Share publicly", kk: "Жария бөлісу" })}
            onClick={() => void shareStory(true)}
          >
            <Share2 size={18} aria-hidden="true" />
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

      <div className="vv-story-media"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          swipe.current = event.touches.length === 1 && !(event.target as Element).closest("button")
            ? { id: touch.identifier, x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchCancel={() => { swipe.current = null; }}
        onTouchEnd={(event) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || event.touches.length || replyOpen || statsOpen || confirmDelete || shareLink) return;
          const touch = Array.from(event.changedTouches).find((item) => item.identifier === start.id);
          if (!touch) return;
          const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
          if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0);
        }}>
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
            src={publicMedia ?? file}
            muted={muted}
            playsInline
            preload="metadata"
            aria-label={title}
            onLoadedData={() => setReady(true)}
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
            src={publicMedia ?? file}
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
        {shareLink || copied ? (
          <div className="vv-story-owner-panel">
            {copied ? (
              <p role="status" className="vv-story-owner-label">
                {tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" })}
              </p>
            ) : (
              <>
                <p className="vv-story-owner-label">
                  {tx({
                    ru: "Скопируй ссылку вручную",
                    en: "Copy the link manually",
                    kk: "Сілтемені қолмен көшіріңіз",
                  })}
                </p>
                <input
                  className="field vv-story-copy"
                  value={shareLink}
                  readOnly
                  dir="ltr"
                  aria-label={tx({
                    ru: "Ссылка на сторис",
                    en: "Story link",
                    kk: "Сторис сілтемесі",
                  })}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  type="button"
                  className="press vv-story-action"
                  onClick={() => setShareLink("")}
                >
                  {closeLabel}
                </button>
              </>
            )}
          </div>
        ) : null}
        {replyOpen ? (
          <form
            className="vv-story-reply"
            onSubmit={(event) => {
              event.preventDefault();
              void sendReply();
            }}
          >
            <p className="vv-story-owner-label">
              {tx({
                ru: "Ответ в личный чат",
                en: "Reply in a private chat",
                kk: "Жеке чатқа жауап беру",
              })}
            </p>
            <div className="vv-story-reply-actions">
              <textarea
                ref={replyInput}
                className="field vv-story-reply-input"
                rows={1}
                maxLength={3900}
                disabled={replySaving}
                value={replyText}
                onChange={(event) => {
                  setReplyText(event.target.value);
                  setReplyError(null);
                }}
                aria-label={tx({
                  ru: "Ответить на сторис",
                  en: "Reply to story",
                  kk: "Сториске жауап беру",
                })}
                placeholder={tx({ ru: "Сообщение", en: "Message", kk: "Хабарлама" })}
              />
              <button
                type="submit"
                className="press vv-story-icon vv-story-send"
                disabled={replySaving || !replyText.trim()}
                aria-label={tx({ ru: "Отправить ответ", en: "Send reply", kk: "Жауапты жіберу" })}
              >
                <Send size={18} aria-hidden="true" />
              </button>
            </div>
            {replyError ? (
              <p className="vv-story-error" role="alert">
                {replyError === "forbidden"
                  ? tx({
                      ru: "Ответы в личку доступны только друзьям.",
                      en: "Only friends can reply privately.",
                      kk: "Жеке жауап тек достарға қолжетімді.",
                    })
                  : replyError === "gone"
                    ? tx({
                        ru: "Сторис больше недоступна.",
                        en: "This story is no longer available.",
                        kk: "Бұл сторис енді қолжетімсіз.",
                      })
                    : replyError === "rate"
                      ? tx({
                          ru: "Слишком много попыток. Повтори чуть позже.",
                          en: "Too many attempts. Try again shortly.",
                          kk: "Әрекеттер тым көп. Біраздан кейін қайталаңыз.",
                        })
                      : tx({
                          ru: "Ответ не удалось отправить. Текст сохранён в поле.",
                          en: "Reply could not be sent. Your text is still here.",
                          kk: "Жауапты жіберу мүмкін болмады. Мәтін өрісте сақталды.",
                        })}
              </p>
            ) : null}
          </form>
        ) : null}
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
        {shareError ? <p role="alert" className="vv-story-error">
          {tx({ ru: "Не удалось создать ссылку", en: "Couldn't create the link", kk: "Сілтеме жасалмады" })}
        </p> : null}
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
            disabled={!previous || deleting || replySaving}
            onClick={() => step(false)}
          >
            <ChevronLeft size={21} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="press vv-story-icon"
            aria-label={pauseLabel}
            disabled={error || statsOpen || confirmDelete || replyOpen || Boolean(shareLink)}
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
            disabled={deleting || replySaving}
            onClick={() => step(true)}
          >
            <ChevronRight size={21} aria-hidden="true" />
          </button>
          <div className="vv-story-control-spacer" />
          {!owner && canReply && onReply ? (
            <button
              type="button"
              className="press vv-story-icon"
              aria-pressed={replyOpen}
              aria-label={tx({ ru: "Ответить", en: "Reply", kk: "Жауап беру" })}
              disabled={error || replySaving}
              onClick={() => setReplyOpen((value) => !value)}
            >
              <MessageCircle size={18} aria-hidden="true" />
            </button>
          ) : null}
          {!publicMedia ? <button
            type="button"
            className="press vv-story-icon"
            disabled={error || replySaving || sharing}
            aria-label={owner ? tx({
              ru: "Скопировать публичную ссылку", en: "Copy public story link", kk: "Жария сілтемені көшіру",
            }) : tx({
              ru: "Скопировать ссылку для Круга", en: "Copy Circle story link", kk: "Круг сілтемесін көшіру",
            })}
            onClick={() => void shareStory()}
          >
            <Link2 size={18} aria-hidden="true" />
          </button> : null}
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
