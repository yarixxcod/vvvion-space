import { localizeKnownUiError } from "@/lib/public-ui-error";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { pushBackLayer } from "@/lib/app-back";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { FeedControls } from "./feed-controls";
import { EMPTY_FEED_QUERY, type FeedQuery } from "@/lib/social/feed-query";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type SetStateAction, type ReactNode } from "react";
import {
  ArrowLeft,
  Bold,
  Clock3,
  Code,
  Ellipsis,
  Flag,
  Eye,
  Heading2,
  Heart,
  Italic,
  Library,
  Link2,
  List,
  MessageCircle,
  Paperclip,
  Quote,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { PersonFace } from "@/components/yaronetic/person-face";
import { PostAttachments } from "@/components/yaronetic/post-media";
import { ScreenClip } from "@/components/yaronetic/screen-clip";
import { SourcePicker } from "@/components/yaronetic/source-picker";
import { LaterBar, LaterList, laterWhen, TimeSheet, useHoldForLater, type LaterRow } from "@/components/yaronetic/later-sheet";
import { changeLaterPost, listLaterPosts } from "@/lib/social/later";
import { megaMark, screenMark, splitChat } from "@/lib/screen/mark";
import { MusicCard } from "@/components/yaronetic/music-dock";
import { isMusicFile } from "@/lib/music/tags";
import { readMegaCard } from "@/lib/social/mega";
import { megaFileUrl } from "@/lib/social/mega-upload";
import { FileTile } from "@/components/yaronetic/file-tile";
import { PICK_MAX } from "@/lib/pick-files";
import { UploadMeter, type UploadView } from "@/components/yaronetic/upload-meter";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { getBearerToken } from "@/lib/auth/client";
import {
  deletePost,
  searchPosts,
  listThread,
  sharePost,
  toggleLike,
  type FeedPost,
} from "@/lib/social/feed";
import { clearJump, readJump } from "@/lib/jump";
import { previewPathPrefix } from "@/lib/preview-path-prefix";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { isNetworkError, loadError } from "@/lib/load-error";
import { useCircleNest } from "@/lib/circle-history";
import { useEdgeBack } from "@/lib/gestures/use-edge-back";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { ReportDialog } from "@/components/yaronetic/report-dialog";
import { useLongPress } from "@/lib/gestures/use-long-press";
import { MessageAction } from "./message-action-menu";
import { PostBody } from "@/components/yaronetic/post-body";
import { ui, type Lang } from "@/lib/i18n";
import { useLang, useTx, txNow } from "@/lib/lang";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { EMPTY_POST_DRAFT, EMPTY_POST_SNAPSHOT, feedDraft, type PostDraft } from "./feed-draft";
import { POST_SOURCE_MAX } from "@/lib/social/post-rich";

const MAX_FILES = PICK_MAX;

const FEED_COPY = {
  imageFailed: {
    ru: "Не удалось обработать фото",
    en: "Could not process the image",
    kk: "Фотосуретті өңдеу мүмкін болмады",
  },
  imageSourceLimit: {
    ru: "Исходное фото больше 24 МБ",
    en: "The original image is larger than 24 MB",
    kk: "Бастапқы фотосурет 24 МБ-тан үлкен",
  },
  imageLimit: {
    ru: "Фото больше 3 МБ",
    en: "The image is larger than 3 MB",
    kk: "Фотосурет 3 МБ-тан үлкен",
  },
  fileNamePhoto: { ru: "фото", en: "photo", kk: "фотосурет" },
  videoLimit: {
    ru: "Видео больше 12 МБ",
    en: "The video is larger than 12 MB",
    kk: "Бейне 12 МБ-тан үлкен",
  },
  fileLimit: {
    ru: "Файл больше 8 МБ",
    en: "The file is larger than 8 MB",
    kk: "Файл 8 МБ-тан үлкен",
  },
  publishFailed: {
    ru: "Не удалось опубликовать",
    en: "Could not publish the post",
    kk: "Жазбаны жариялау мүмкін болмады",
  },
  moderationBlocked: { ru: "Пост не прошёл модерацию. Черновик сохранён.", en: "The post did not pass moderation. Your draft is still here.", kk: "Жазба модерациядан өтпеді. Нобай сақталды." },
  moderationWaiting: { ru: "Очередь проверки занята. Черновик сохранён, попробуйте чуть позже.", en: "The review queue is busy. Your draft is still here; try again shortly.", kk: "Тексеру кезегі бос емес. Нобай сақталды, кейінірек қайталаңыз." },
  moderationUnavailable: { ru: "Проверка пока недоступна. Пост не опубликован, черновик сохранён.", en: "Review is temporarily unavailable. The post was not published; your draft is still here.", kk: "Тексеру уақытша қолжетімсіз. Жазба жарияланбады, нобай сақталды." },
  publishing: { ru: "Публикуем…", en: "Publishing…", kk: "Жариялануда…" },
  moderationNotice: { ru: "Текст поста и сведения о вложениях могут быть отправлены модели для проверки перед публикацией.", en: "Post text and attachment details may be sent to a model for review before publishing.", kk: "Жариялар алдында жазба мәтіні мен тіркеме деректері модельге тексеруге жіберілуі мүмкін." },
  feedUnavailable: { ru: "Лента недоступна", en: "Feed is unavailable", kk: "Таспа қолжетімсіз" },
  loadFailed: {
    ru: "Не удалось загрузить записи",
    en: "Could not load posts",
    kk: "Жазбаларды жүктеу мүмкін болмады",
  },
  openFailed: {
    ru: "Не удалось открыть ветку",
    en: "Could not open the discussion",
    kk: "Талқылауды ашу мүмкін болмады",
  },
  file: { ru: "Файл", en: "File", kk: "Файл" },
  plus: { ru: "и ещё", en: "and", kk: "және тағы" },
  linkCopied: {
    ru: "Ссылка на запись скопирована",
    en: "Post link copied",
    kk: "Жазба сілтемесі көшірілді",
  },
  linkFailed: {
    ru: "Не удалось создать ссылку",
    en: "Could not create a link",
    kk: "Сілтеме жасау мүмкін болмады",
  },
  reply: { ru: "Ответить в ветку", en: "Reply to the discussion", kk: "Талқылауға жауап беру" },
  whatsNew: { ru: "Что нового?", en: "What’s new?", kk: "Қандай жаңалық бар?" },
  published: { ru: "Запись опубликована", en: "Post published", kk: "Жазба жарияланды" },
  loading: { ru: "Загрузка", en: "Loading", kk: "Жүктелуде" },
  retry: { ru: "Повторить", en: "Try again", kk: "Қайталау" },
  noMatches: {
    ru: "По этим условиям записей нет. Измените поиск или фильтры.",
    en: "No matching posts. Change your search or filters.",
    kk: "Сәйкес жазбалар жоқ. Іздеуді немесе сүзгілерді өзгертіңіз.",
  },
  empty: {
    ru: "Пока тихо. Первая запись может быть вашей.",
    en: "Nothing here yet. Why not write the first post?",
    kk: "Әзірге жазба жоқ. Алғашқы жазбаны сіз жаза аласыз.",
  },
  loadingMore: { ru: "Загружаем…", en: "Loading…", kk: "Жүктелуде…" },
  showMore: { ru: "Показать ещё", en: "Show more", kk: "Тағы көрсету" },
  textSample: { ru: "текст", en: "text", kk: "мәтін" },
  maxFiles: {
    ru: "Можно приложить не больше 10 файлов",
    en: "You can attach up to 10 files",
    kk: "10 файлға дейін тіркеуге болады",
  },
  library: { ru: "Читальня", en: "Library", kk: "Оқу залы" },
  fileOpenFailed: {
    ru: "Файл не открылся",
    en: "Could not open the file",
    kk: "Файлды ашу мүмкін болмады",
  },
  text: { ru: "Текст", en: "Text", kk: "Мәтін" },
  preview: { ru: "Превью", en: "Preview", kk: "Алдын ала қарау" },
  bold: { ru: "Жирный", en: "Bold", kk: "Қалың" },
  italic: { ru: "Курсив", en: "Italic", kk: "Көлбеу" },
  heading: { ru: "Заголовок", en: "Heading", kk: "Тақырып" },
  list: { ru: "Список", en: "List", kk: "Тізім" },
  listItem: { ru: "пункт", en: "item", kk: "тармақ" },
  link: { ru: "Ссылка", en: "Link", kk: "Сілтеме" },
  linkSample: { ru: "ссылка", en: "link", kk: "сілтеме" },
  quote: { ru: "Цитата", en: "Quote", kk: "Дәйексөз" },
  quoteSample: { ru: "цитата", en: "quote", kk: "дәйексөз" },
  code: { ru: "Код", en: "Code", kk: "Код" },
  codeSample: { ru: "код", en: "code", kk: "код" },
  emptyPreview: {
    ru: "Здесь будет запись",
    en: "Your post will appear here",
    kk: "Жазбаңыз осында көрсетіледі",
  },
  formats: {
    ru: "Поддерживается Markdown и HTML",
    en: "Markdown and HTML supported",
    kk: "Markdown және HTML қолданылады",
  },
  attachHint: {
    ru: "Приложить фото, видео или файл",
    en: "Attach a photo, video or file",
    kk: "Фотосурет, бейне немесе файл тіркеу",
  },
  attach: { ru: "Вложить", en: "Attach", kk: "Тіркеу" },
  fromCircle: { ru: "Из круга", en: "From Circle", kk: "Шеңберден" },
  publish: { ru: "Опубликовать", en: "Publish", kk: "Жариялау" },
  publishNow: { ru: "Опубликовать сейчас", en: "Publish now", kk: "Қазір жариялау" },
  publishLater: { ru: "Опубликовать позже", en: "Publish later", kk: "Кейін жариялау" },
  laterPosts: { ru: "Отложенные записи", en: "Scheduled posts", kk: "Кейінге қалдырылған жазбалар" },
  scheduled: { ru: "Запись появится", en: "The post will appear", kk: "Жазба шығады:" },
  removeAttachment: { ru: "Убрать вложение", en: "Remove attachment", kk: "Тіркемені алып тастау" },
  fileUnavailable: {
    ru: "Файл не открывается",
    en: "The file is unavailable",
    kk: "Файл қолжетімсіз",
  },
  likes: { ru: "Нравится", en: "Likes", kk: "Ұнатулар" },
  replies: { ru: "Ответы", en: "Replies", kk: "Жауаптар" },
  sharePost: { ru: "Поделиться записью", en: "Share post", kk: "Жазбамен бөлісу" },
  deletePost: { ru: "Удалить запись", en: "Delete post", kk: "Жазбаны жою" },
  postActions: { ru: "Действия с записью", en: "Post actions", kk: "Жазба әрекеттері" },
  post: { ru: "Запись", en: "Post", kk: "Жазба" },
  share: { ru: "Поделиться", en: "Share", kk: "Бөлісу" },
  delete: { ru: "Удалить", en: "Delete", kk: "Жою" },
  report: { ru: "Пожаловаться", en: "Report", kk: "Шағымдану" },
  newPost: { ru: "Новая публикация", en: "New post", kk: "Жаңа жазба" },
  editorDescription: {
    ru: "Текст, оформление и вложения",
    en: "Text, formatting and attachments",
    kk: "Мәтін, пішімдеу және тіркемелер",
  },
  closeEditor: { ru: "Закрыть редактор", en: "Close editor", kk: "Өңдегішті жабу" },
  missingPost: {
    ru: "Запись удалена или недоступна",
    en: "This post was deleted or is unavailable",
    kk: "Жазба жойылған немесе қолжетімсіз",
  },
  backToFeed: { ru: "Вернуться в ленту", en: "Back to feed", kk: "Таспаға оралу" },
  replyingTo: { ru: "Ответ для", en: "Reply to", kk: "Жауап:" },
  limits: {
    ru: "До 10 файлов, вместе до 20 МБ: фото 3 МБ, видео 12 МБ, другие файлы 8 МБ",
    en: "Up to 10 files, 20 MB together: photos 3 MB, videos 12 MB, other files 8 MB",
    kk: "10 файлға дейін, барлығы 20 МБ: фотосурет 3 МБ, бейне 12 МБ, басқа файлдар 8 МБ",
  },
} satisfies Record<string, Record<Lang, string>>;

function useFeedCopy() {
  const translate = useTx();
  return useCallback((key: keyof typeof FEED_COPY) => translate(FEED_COPY[key]), [translate]);
}

function feedCopyNow(key: keyof typeof FEED_COPY) {
  return txNow(FEED_COPY[key]);
}

function when(value: string, lang: Lang) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const locale = lang === "en" ? "en-GB" : lang === "kk" ? "kk-KZ" : "ru-RU";
  return date.toLocaleString(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fileUrl(id: string) {
  const token = getBearerToken();
  const path = `/api/post-file/${id}`;
  return token ? `${path}?t=${encodeURIComponent(token)}` : path;
}

function guessMime(file: File): string {
  if (file.type && file.type !== "image/jpg") return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".gif")) return "image/gif";
  if (name.endsWith(".mp4")) return "video/mp4";
  if (name.endsWith(".webm")) return "video/webm";
  if (name.endsWith(".pdf")) return "application/pdf";
  if (name.endsWith(".txt")) return "text/plain";
  if (name.endsWith(".zip")) return "application/zip";
  return file.type || "";
}

async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(feedCopyNow("imageFailed"));
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.86),
  );
  if (!blob) throw new Error(feedCopyNow("imageFailed"));
  if (blob.size > 3_000_000) throw new Error(feedCopyNow("imageLimit"));
  const base = file.name.replace(/\.\w+$/, "") || feedCopyNow("fileNamePhoto");
  return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}

/** Bound raw selections as well as uploads. JPEG/WebP originals can be
 * larger because the client downscales them before sending. */
function rawFileLimit(mime: string): { bytes: number; error: keyof typeof FEED_COPY } {
  if (mime.startsWith("image/")) {
    return mime === "image/gif"
      ? { bytes: 3_000_000, error: "imageLimit" }
      : { bytes: 24_000_000, error: "imageSourceLimit" };
  }
  return mime.startsWith("video/")
    ? { bytes: 12_000_000, error: "videoLimit" }
    : { bytes: 8_000_000, error: "fileLimit" };
}

async function boundedFileBlob(response: Response, maxBytes: number): Promise<Blob | null> {
  if (Number(response.headers.get("Content-Length") || 0) > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  // Older engines without a readable stream still honour the disk item's
  // metadata check and the actual blob length check in the picker.
  if (!response.body) {
    const blob = await response.blob();
    return blob.size <= maxBytes ? blob : null;
  }
  const reader = response.body.getReader();
  const parts: ArrayBuffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value.slice().buffer);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(parts, { type: response.headers.get("Content-Type") ?? "" });
}

async function prepareFile(file: File): Promise<File> {
  const mime = guessMime(file);
  if (mime.startsWith("image/") && mime !== "image/gif") return shrinkImage(file);
  const cap = mime.startsWith("video/")
    ? 12_000_000
    : mime.startsWith("image/")
      ? 3_000_000
      : 8_000_000;
  if (file.size > cap) {
    throw new Error(
      mime.startsWith("video/")
        ? feedCopyNow("videoLimit")
        : mime.startsWith("image/")
          ? feedCopyNow("imageLimit")
          : feedCopyNow("fileLimit"),
    );
  }
  if (file.type === mime) return file;
  return new File([file], file.name, { type: mime });
}

function postForm(
  url: string,
  headers: Headers,
  body: FormData,
  onTick: (loaded: number, total: number) => void,
): Promise<{ ok: boolean; message: string; code?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onTick(event.loaded, event.total);
    };
    xhr.onload = () => {
      let message = "";
      let code: string | undefined;
      try {
        const parsed = xhr.responseText
          ? (JSON.parse(xhr.responseText) as { message?: string; code?: unknown })
          : null;
        message = parsed?.message || "";
        if (typeof parsed?.code === "string") code = parsed.code;
      } catch {
        message = "";
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, message, code });
    };
    xhr.onerror = () => reject(new Error(feedCopyNow("publishFailed")));
    xhr.send(body);
  });
}

export function Feed() {
  const { user, isPending } = useCurrentUserState();
  const owner = user?.id ?? null;
  useEffect(() => { if (!isPending) feedDraft.activate(owner); }, [isPending, owner]);
  return owner ? <FeedSession key={owner} owner={owner} /> : null;
}

function FeedSession({ owner }: { owner: string }) {
  const copy = useFeedCopy();
  const lang = useLang();
  const [posts, setPosts] = useState<FeedPost[] | null>(null);
  const [filter, setFilter] = useState<FeedQuery>({ ...EMPTY_FEED_QUERY });
  const [composeOpen, setComposeOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [moreBusy, setMoreBusy] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const nextOffset = useRef(0);
  const epoch = useRef(0);


  const [thread, setThread] = useState<FeedPost[] | null>(null);
  const [threadError, setThreadError] = useState(false);
  const threadEpoch = useRef(0);
  const activeThread = useRef<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draftSnapshot = useSyncExternalStore(feedDraft.subscribe, () => feedDraft.read(owner), () => EMPTY_POST_SNAPSHOT);
  const posting = busy || draftSnapshot.publishing;
  useEffect(() => {
    if (!composeOpen) return;
    return pushBackLayer(() => {
      if (!posting) setComposeOpen(false);
    });
  }, [composeOpen, posting]);

  const [meter, setMeter] = useState<UploadView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const mine = ++epoch.current;
    setLoading(true);
    try {
      const page = await searchPosts({ data: { ...filter, offset: 0 } });
      if (mine !== epoch.current) return;
      setPosts(page.posts);
      setHasMore(page.hasMore);
      nextOffset.current = page.nextOffset;
      setError(null);
    } catch (err) {
      if (mine === epoch.current) {
        setError(err instanceof Error ? err.message : copy("feedUnavailable"));
        setPosts((current) => current ?? []);
      }
    } finally {
      if (mine === epoch.current) setLoading(false);
    }
  }, [filter, copy]);
  useEffect(() => {
    setLoading(true);
    setHasMore(false);
    const timer = setTimeout(() => void refresh(), filter.query ? 300 : 0);
    return () => {
      clearTimeout(timer);
      // This is a request sequence, not a DOM ref; invalidate in-flight responses.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      epoch.current++;
    };
  }, [refresh, filter.query]);
  async function loadMore() {
    if (moreBusy || !hasMore || loading) return;
    const mine = epoch.current;
    setMoreBusy(true);
    try {
      const page = await searchPosts({ data: { ...filter, offset: nextOffset.current } });
      if (mine !== epoch.current) return;
      setPosts((old) => {
        const ids = new Set(old?.map((p) => p.id));
        return [...(old || []), ...page.posts.filter((p) => !ids.has(p.id))];
      });
      setHasMore(page.hasMore);
      nextOffset.current = page.nextOffset;
    } catch {
      toast.error(copy("loadFailed"));
    } finally {
      setMoreBusy(false);
    }
  }

  const closeThread = useCallback(() => {
    ++threadEpoch.current;
    activeThread.current = null;
    setOpenId(null);
    setThread(null);
    setThreadError(false);
    void refresh();
  }, [refresh]);
  useCircleNest(Boolean(openId), closeThread);
  const edge = useEdgeBack(Boolean(openId), closeThread);
  useEffect(() => {
    if (!openId) return;
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [openId]);

  const loadThread = useCallback(async (id: string, showLoading = false) => {
    const request = ++threadEpoch.current;
    if (showLoading) {
      setThread(null);
      setThreadError(false);
    }
    try {
      const rows = await listThread({ data: id });
      if (request === threadEpoch.current && activeThread.current === id) {
        setThread(rows);
        setThreadError(false);
      }
    } catch {
      if (request === threadEpoch.current && activeThread.current === id && showLoading) {
        setThreadError(true);
      }
    }
  }, []);

  const open = useCallback(
    (id: string) => {
      activeThread.current = id;
      setOpenId(id);
      void loadThread(id, true);
    },
    [loadThread],
  );

  useEffect(() => {
    function take() {
      const jump = readJump();
      if (!jump?.post) return;
      clearJump();
      open(jump.post);
    }
    take();
    window.addEventListener("vvvion-jump", take);
    return () => window.removeEventListener("vvvion-jump", take);
  }, [open]);

  const [later, setLater] = useState<LaterRow[]>([]);
  const [laterOpen, setLaterOpen] = useState(false);
  const readLater = useCallback(() => listLaterPosts().then((rows) => setLater(rows.map(({ post, dueAt }) => ({ id: post.id, dueAt, text: splitChat(post.body).text.replace(/<[^>]*(?:>|$)/g, " ").replace(/\s+/g, " ").trim(), note: post.files.map((file) => file.name).join(", ") || copy("post") })))).catch(() => undefined), [copy]);
  useEffect(() => { if (owner) void readLater(); }, [owner, readLater]);

  async function publish(body: string, parentId: string, files: File[], dueAt?: string) {
    if (busy) throw Error();
    const publishScope = feedDraft.scope(owner);
    if (!body.trim() && files.length === 0) return;
    setBusy(true);
    try {
      if (files.length) {
        const total = files.reduce((sum, file) => sum + file.size, 0);
        setMeter({
          name:
            files.length > 1
              ? `${files[0]?.name ?? copy("file")} ${copy("plus")} ${files.length - 1}`
              : files[0]?.name || copy("file"),
          ratio: 0,
          loaded: 0,
          total,
        });
      }
      const prepared = await Promise.all(files.map((file) => prepareFile(file)));
      if (publishScope === null || feedDraft.scope(owner) !== publishScope) throw Error();
      const form = new FormData();
      form.set("body", body.trim());
      if (parentId) form.set("parentId", parentId);
      if (dueAt) form.set("dueAt", dueAt);
      for (const file of prepared) form.append("file", file, file.name);
      const headers = new Headers();
      const token = getBearerToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await postForm("/api/posts", headers, form, (loaded, total) => {
        if (!prepared.length) return;
        const name =
          prepared.length > 1
            ? `${prepared[0]?.name ?? copy("file")} ${copy("plus")} ${prepared.length - 1}`
            : prepared[0]?.name || copy("file");
        setMeter({
          name,
          ratio: total ? loaded / total : 1,
          loaded,
          total,
        });
      });
      if (!response.ok) {
        const moderation = response.code === "moderation_blocked" ? "moderationBlocked"
          : response.code === "moderation_waiting" ? "moderationWaiting"
          : response.code === "moderation_unavailable" ? "moderationUnavailable" : null;
        if (moderation && publishScope === feedDraft.scope(owner)) {
          toast.error(copy(moderation));
          throw new Error("moderation-already-reported");
        }
        throw new Error(response.message || copy("publishFailed"));
      }
      haptic("medium");
      if (parentId) {
        if (activeThread.current === parentId) void loadThread(parentId);
        void refresh();
      } else if (dueAt) {
        await readLater();
      } else {
        await refresh();
      }
    } catch (err) {
      if (publishScope !== null && publishScope === feedDraft.scope(owner) && !(err instanceof Error && err.message === "moderation-already-reported")) {
        toast.error(localizeKnownUiError(err, lang) ?? copy("publishFailed"));
      }
      throw err;
    } finally {
      setMeter(null);
      setBusy(false);
    }
  }

  async function share(post: FeedPost) {
    try {
      const { token } = await sharePost({ data: post.id });
      const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
      const url = `${window.location.origin}${prefix}/p/${token}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(copy("linkCopied"));
      } catch {
        toast(url);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : copy("linkFailed"));
    }
  }

  function like(post: FeedPost, where: "list" | "thread") {
    haptic(post.liked ? "selection" : "light");
    const flip = (item: FeedPost) =>
      item.id === post.id
        ? { ...item, liked: !item.liked, likes: item.likes + (item.liked ? -1 : 1) }
        : item;
    if (where === "list") setPosts((current) => current?.map(flip) ?? null);
    else setThread((current) => current?.map(flip) ?? null);
    void toggleLike({ data: post.id }).catch(() => {
      if (where === "list") void refresh();
      else if (openId && activeThread.current === openId) void loadThread(openId);
    });
  }

  if (openId) {
    const root = thread?.find((item) => item.id === openId && !item.parentId) ?? null;
    const replies = thread?.filter((item) => item.parentId) ?? [];
    const repliesById = new Map(replies.map((reply) => [reply.id, reply]));
    return (
      <div className="flex h-full min-h-0 flex-col" {...edge} style={edge.style}>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <button
            type="button"
            className="press inline-flex h-11 items-center gap-1 rounded-xl px-2 text-sm text-muted"
            onClick={closeThread}
          >
            <ArrowLeft className="size-4" />
            {ui(lang, "feed")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {threadError ? (
            <div className="px-3 py-8 text-center" role="alert">
              <p className="text-sm text-muted">{copy("openFailed")}</p>
              <button
                type="button"
                className="press mt-3 min-h-11 rounded-xl border border-line px-4 text-sm"
                onClick={() => void loadThread(openId, true)}
              >
                {copy("retry")}
              </button>
            </div>
          ) : thread === null ? (
            <PageLoader compact />
          ) : !root ? (
            <div className="px-3 py-8 text-center">
              <p className="text-sm text-muted" role="status">
                {copy("missingPost")}
              </p>
              <button
                type="button"
                className="press mt-3 min-h-11 rounded-xl border border-line px-4 text-sm"
                onClick={closeThread}
              >
                {copy("backToFeed")}
              </button>
            </div>
          ) : (
            <>
              <PostRow
                post={root}
                onLike={() => like(root, "thread")}
                onShare={() => void share(root)}
              />
              <div className="ms-5 border-s border-line ps-3">
                {replies.map((post) => (
                  <PostRow
                    key={post.id}
                    post={post}
                    replyToAuthor={post.parentId ? repliesById.get(post.parentId)?.author : undefined}
                    onLike={() => like(post, "thread")}
                    onShare={() => void share(post)}
                    onDelete={
                      post.mine
                        ? () => {
                            haptic("heavy");
                            setThread(
                              (current) => current?.filter((item) => item.id !== post.id) ?? null,
                            );
                            void deletePost({ data: post.id }).catch(() => {
                              if (activeThread.current === openId) void loadThread(openId);
                            });
                          }
                        : undefined
                    }
                  />
                ))}
              </div>
            </>
          )}
        </div>
        {root && !threadError ? (
          <Composer
            key={openId}
            placeholder={copy("reply")}
            busy={busy}
            meter={meter}
            onSubmit={(body, files) => publish(body, openId, files)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <FeedControls
        value={filter}
        onChange={setFilter}
        loading={loading}
        onWrite={() => setComposeOpen(true)}
      />
      {laterOpen ? <LaterList title={copy("laterPosts")} now={copy("publishNow")} rows={later} onClose={() => setLaterOpen(false)}
        onAct={async (id, act, at) => { try { await changeLaterPost({ data: { id, do: act, dueAt: at } }); } finally { await readLater(); if (act === "now") void refresh(); } }} /> : null}
      <PostEditorDialog open={composeOpen} onOpenChange={setComposeOpen} busy={posting}>
        <Composer
          placeholder={copy("whatsNew")}
          draftOwner={owner}
          onPublished={(dueAt) => {
            setComposeOpen(false);
            toast.success(dueAt ? `${copy("scheduled")} ${laterWhen(new Date(dueAt), lang)}` : copy("published"));
          }}
          busy={posting}
          meter={meter}
          onSubmit={(body, files, dueAt) => publish(body, "", files, dueAt)}
        />
      </PostEditorDialog>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className={cn("mx-auto w-full min-w-0 max-w-3xl px-3 pb-6 sm:px-5", posts === null && "h-full")}>
          {later.length ? <div className="pt-3"><LaterBar rows={later} onOpen={() => setLaterOpen(true)} /></div> : null}
          {posts === null ? (
            <PageLoader fill label={copy("loading")} />
          ) : error && isNetworkError(error) ? (
            <SectionUnavailable retry={() => void refresh()} />
          ) : error ? (
            <div className="px-1 py-6 text-center">
              <p className="text-sm text-danger">{loadError(error)}</p>
              <button
                type="button"
                className="press mt-3 h-11 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg"
                onClick={() => void refresh()}
              >
                {copy("retry")}
              </button>
            </div>
          ) : posts.length === 0 ? (
            <p className="px-1 py-8 text-center text-sm text-muted">
              {filter.query || filter.after || filter.before || filter.minLikes || filter.likedOnly
                ? copy("noMatches")
                : copy("empty")}
            </p>
          ) : (
            posts.map((post) => (
              <PostRow
                key={post.id}
                post={post}
                onLike={() => like(post, "list")}
                onOpen={() => void open(post.id)}
                onShare={() => void share(post)}
                onDelete={
                  post.mine
                    ? () => {
                        haptic("heavy");
                        setPosts(
                          (current) => current?.filter((item) => item.id !== post.id) ?? null,
                        );
                        void deletePost({ data: post.id }).catch(() => void refresh());
                      }
                    : undefined
                }
              />
            ))
          )}
          {hasMore && !error ? (
            <button
              type="button"
              disabled={moreBusy || loading}
              className="press my-4 min-h-11 w-full rounded-2xl border border-line px-4 text-sm"
              onClick={() => void loadMore()}
            >
              {moreBusy ? copy("loadingMore") : copy("showMore")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Composer({
  placeholder,
  draftOwner,
  onPublished,
  busy,
  meter,
  onSubmit,
}: {
  placeholder: string;
  draftOwner?: string;
  onPublished?: (dueAt?: string) => void;
  busy: boolean;
  meter: UploadView | null;
  onSubmit: (body: string, files: File[], dueAt?: string) => Promise<void>;
}) {
  const copy = useFeedCopy();
  const snapshot = useSyncExternalStore(feedDraft.subscribe, () => feedDraft.read(draftOwner), () => EMPTY_POST_SNAPSHOT);
  const [localDraft, setLocalDraft] = useState(EMPTY_POST_DRAFT);
  const draft = draftOwner ? snapshot.draft : localDraft;
  const scope = draftOwner ? feedDraft.scope(draftOwner) : null;
  const { value, files, clips, megas } = draft;
  const [fromCircle, setFromCircle] = useState(false);
  const localSubmit = useRef(false);

  function setField<K extends keyof PostDraft>(key: K, change: SetStateAction<PostDraft[K]>) {
    const update = (previous: PostDraft) => {
      const next = typeof change === "function" ? change(previous[key]) : change;
      return Object.is(next, previous[key]) ? previous : { ...previous, [key]: next };
    };
    if (draftOwner) feedDraft.update(draftOwner, scope, update);
    else setLocalDraft(update);
  }

  const setValue = (change: SetStateAction<PostDraft["value"]>) => setField("value", change);
  const setFiles = (change: SetStateAction<PostDraft["files"]>) => setField("files", change);
  const setClips = (change: SetStateAction<PostDraft["clips"]>) => setField("clips", change);
  const setMegas = (change: SetStateAction<PostDraft["megas"]>) => setField("megas", change);
  const [preview, setPreview] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  function insert(before: string, after = "", placeholder = copy("textSample")) {
    const el = areaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`.slice(
      0,
      POST_SOURCE_MAX,
    );
    setValue(next);
    setPreview(false);
    const caret = Math.min(start + before.length + selected.length, next.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(caret, caret);
    });
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const valid: File[] = [];
    for (const file of Array.from(list).slice(0, MAX_FILES)) {
      const limit = rawFileLimit(guessMime(file));
      if (file.size > limit.bytes) toast.error(copy(limit.error));
      else valid.push(file);
    }
    if (files.length + list.length > MAX_FILES) toast(copy("maxFiles"));
    if (valid.length) setFiles((current) => [...current, ...valid].slice(0, MAX_FILES));
  }

  const [timing, setTiming] = useState(false);
  const hold = useHoldForLater(() => setTiming(true));
  async function submit(event?: FormEvent, dueAt?: string): Promise<boolean> {
    event?.preventDefault();
    const marks = [
      ...clips.map((clip) => screenMark(clip.id)),
      ...megas.map((file) => megaMark(file.id)),
    ].join("\n");
    const room = Math.max(0, POST_SOURCE_MAX - marks.length - (marks ? 1 : 0));
    const body = [value.trim().slice(0, room), marks].filter(Boolean).join("\n");
    if (busy || localSubmit.current || (!body && files.length === 0)) return false;
    const operation = draftOwner ? feedDraft.start(draftOwner, scope, draft) : null;
    if (draftOwner && !operation) return false;
    localSubmit.current = true;
    try {
      await onSubmit(body, files, dueAt);
      if (draftOwner && operation) {
        if (feedDraft.finish(draftOwner, operation, true)) onPublished?.(dueAt);
      } else {
        setLocalDraft((current) => current === draft ? EMPTY_POST_DRAFT : current);
        onPublished?.(dueAt);
      }
      return true;
    } catch {
      if (draftOwner && operation) feedDraft.finish(draftOwner, operation, false);
      /* the parent already toasted */
      return false;
    } finally {
      localSubmit.current = false;
    }
  }

  const nothing = !value.trim() && files.length === 0 && clips.length === 0 && megas.length === 0;
  return (
    <form className="post-composer p-3 sm:p-5" onSubmit={(event) => void submit(event)}>
      {files.length > 0 ? (
        <div className="ft-row mb-1">
          {files.map((file) => <FileTile key={`${file.name}-${file.size}-${file.lastModified}`} name={file.name} size={file.size} file={file} progress={meter ? meter.ratio : undefined}
            onEdit={(next) => setFiles((current) => current.map((item) => item === file ? next : item))}
            onRemove={meter ? undefined : () => setFiles((current) => current.filter((item) => item !== file))} />)}
        </div>
      ) : meter ? <div className="mb-2"><UploadMeter view={meter} /></div> : null}
      <SourcePicker
        open={fromCircle}
        onClose={() => setFromCircle(false)}
        onBook={(_id, title) => {
          setValue((current) =>
            `${current}${current ? "\n" : ""}${copy("library")}: ${title}`.slice(
              0,
              POST_SOURCE_MAX,
            ),
          );
          setFromCircle(false);
        }}
        onVideo={(id, title) => {
          setClips((current) =>
            current.some((clip) => clip.id === id)
              ? current
              : [...current, { id, title }].slice(0, 3),
          );
          setFromCircle(false);
        }}
        onDisk={(item) => {
          setFromCircle(false);
          const limit = rawFileLimit(item.mime);
          if (item.bytes > limit.bytes) { toast.error(copy(limit.error)); return; }
          if (files.length >= MAX_FILES) { toast(copy("maxFiles")); return; }
          void fetch(item.url, { credentials: "same-origin" })
            .then(async (response) => {
              if (!response.ok) throw new Error(copy("fileOpenFailed"));
              const blob = await boundedFileBlob(response, limit.bytes);
              if (!blob) throw new Error(copy(limit.error));
              const file = new File([blob], item.name, { type: item.mime || blob.type });
              setFiles((current) => [...current, file].slice(0, MAX_FILES));
            })
            .catch((err: unknown) =>
              toast.error(err instanceof Error ? err.message : copy("fileOpenFailed")),
            );
        }}
        onMega={(file) => {
          setMegas((current) =>
            current.some((item) => item.id === file.id)
              ? current
              : [...current, { id: file.id, name: file.name }].slice(0, 3),
          );
          setFromCircle(false);
        }}
      />
      {megas.length > 0 ? (
        <div className="ft-row mb-1">
          {megas.map((file) => <FileTile key={file.id} name={file.name} onRemove={() => setMegas((current) => current.filter((item) => item.id !== file.id))} />)}
        </div>
      ) : null}
      {clips.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1">
          {clips.map((clip) => (
            <button
              key={clip.id}
              type="button"
              className="press inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-line px-2 text-xs"
              onClick={() => setClips((current) => current.filter((item) => item.id !== clip.id))}
            >
              <span className="truncate">{clip.title}</span>
              <X className="size-3 shrink-0" />
            </button>
          ))}
        </div>
      ) : null}
      <div className="mb-3 flex min-w-0 items-center gap-1 overflow-x-auto pb-1">
        <button
          type="button"
          className={cn(
            "press h-11 shrink-0 rounded-xl px-3 text-sm",
            !preview ? "bg-subtle text-fg" : "text-muted",
          )}
          onClick={() => setPreview(false)}
        >
          {copy("text")}
        </button>
        <button
          type="button"
          className={cn(
            "press inline-flex h-11 shrink-0 items-center gap-1 rounded-xl px-3 text-sm",
            preview ? "bg-subtle text-fg" : "text-muted",
          )}
          onClick={() => setPreview(true)}
        >
          <Eye className="size-4" />
          {copy("preview")}
        </button>
        {preview ? null : (
          <>
            <span className="mx-1 hidden h-6 w-px bg-line sm:inline" aria-hidden="true" />
            <Tool label={copy("bold")} onClick={() => insert("**", "**")}>
              <Bold className="size-4" />
            </Tool>
            <Tool label={copy("italic")} onClick={() => insert("*", "*")}>
              <Italic className="size-4" />
            </Tool>
            <Tool label={copy("heading")} onClick={() => insert("## ", "", copy("heading"))}>
              <Heading2 className="size-4" />
            </Tool>
            <Tool label={copy("list")} onClick={() => insert("- ", "", copy("listItem"))}>
              <List className="size-4" />
            </Tool>
            <Tool
              label={copy("link")}
              onClick={() => insert("[", "](https://)", copy("linkSample"))}
            >
              <Link2 className="size-4" />
            </Tool>
            <Tool label={copy("quote")} onClick={() => insert("> ", "", copy("quoteSample"))}>
              <Quote className="size-4" />
            </Tool>
            <Tool label={copy("code")} onClick={() => insert("`", "`", copy("codeSample"))}>
              <Code className="size-4" />
            </Tool>
          </>
        )}
      </div>
      {preview ? (
        <div className="max-h-[40dvh] min-h-[5rem] overflow-auto rounded-2xl border border-line bg-bg px-3 py-2">
          {value.trim() ? (
            <PostBody text={value.trim()} />
          ) : (
            <p className="text-sm text-faint">{copy("emptyPreview")}</p>
          )}
        </div>
      ) : (
        <textarea
          ref={areaRef}
          id="feed-composer"
          value={value}
          maxLength={POST_SOURCE_MAX}
          rows={4}
          placeholder={placeholder}
          aria-label={placeholder}
          className="max-h-[45dvh] min-h-[28dvh] w-full resize-y rounded-2xl border border-line bg-bg px-3 py-2 text-base leading-6 outline-none placeholder:text-faint"
          onChange={(event) => setValue(event.target.value)}
        />
      )}
      <p className="mt-1 flex items-center justify-between gap-2 text-xs text-faint">
        <span>{copy("formats")}</span>
        <span
          className="tabular-nums"
          aria-live={value.length >= POST_SOURCE_MAX - 500 ? "polite" : "off"}
        >
          {value.length}/{POST_SOURCE_MAX}
        </span>
      </p>
      <p id="feed-attachment-limits" className="mt-2 text-xs text-faint">
        {copy("limits")}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          className="press inline-flex size-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-line text-muted sm:w-auto sm:px-3"
          aria-label={copy("attachHint")}
          aria-describedby="feed-attachment-limits"
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="size-4" />
          <span className="hidden whitespace-nowrap sm:inline">{copy("attach")}</span>
        </button>
        <button
          type="button"
          className="press inline-flex size-11 shrink-0 items-center justify-center gap-1 rounded-xl border border-line text-muted sm:w-auto sm:px-3"
          aria-label={copy("fromCircle")}
          onClick={() => setFromCircle((value) => !value)}
        >
          <Library className="size-4" />
          <span className="hidden whitespace-nowrap sm:inline">{copy("fromCircle")}</span>
        </button>
        {draftOwner ? <button type="button" className="press ml-auto grid size-11 shrink-0 place-items-center rounded-xl border border-line text-muted disabled:opacity-40" disabled={busy || nothing}
          aria-label={copy("publishLater")} title={copy("publishLater")} onClick={() => setTiming(true)}><Clock3 className="size-4" aria-hidden /></button> : null}
        {timing ? <TimeSheet title={copy("publishLater")} verb={copy("publish")} onClose={() => setTiming(false)}
          onPick={async (dueAt) => { if (!(await submit(undefined, dueAt))) throw new Error("not scheduled"); }} /> : null}
        <button
          type="submit"
          disabled={busy || nothing}
          {...(draftOwner ? hold : {})}
          className={cn("press h-11 shrink-0 whitespace-nowrap rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40", !draftOwner && "ml-auto")}
        >
          <span aria-live="polite">{busy ? copy("publishing") : copy("publish")}</span>
        </button>
      </div>
      {draftOwner ? <p className="mt-2 text-xs text-muted">{copy("moderationNotice")}</p> : null}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf,text/plain,application/zip,.txt,.zip"
        className="hidden"
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </form>
  );
}

function Tool({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="press inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-subtle"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function PostText({ body }: { body: string }) {
  const clip = splitChat(body);
  return (
    <>
      {clip.text ? <PostBody text={clip.text} /> : null}
      {clip.screen.map((id) => (
        <ScreenClip key={id} id={id} />
      ))}
      {clip.mega.map((id) => (
        <FeedMega key={id} id={id} />
      ))}
    </>
  );
}

function FeedMega({ id }: { id: string }) {
  const copy = useFeedCopy();
  const [card, setCard] = useState<
    { name: string; mime: string; bytes: number } | null | undefined
  >(undefined);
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
  if (card === null) return <p className="mt-1 text-xs text-faint">{copy("fileUnavailable")}</p>;
  if (!card) return <PageLoader compact />;
  if (isMusicFile(card.name, card.mime))
    return <MusicCard name={card.name} src={megaFileUrl(id, "view", true)} />;
  return (
    <FileTile className="mt-1.5" name={card.name} mime={card.mime} size={card.bytes} href={megaFileUrl(id, "file", true)} download={card.name} src={card.mime.startsWith("image/") ? megaFileUrl(id, "view", true) : null} />
  );
}

export function PostRow({
  post,
  replyToAuthor,
  onLike,
  onOpen,
  onShare,
  onDelete,
}: {
  post: FeedPost;
  replyToAuthor?: string;
  onLike: () => void;
  onOpen?: () => void;
  onShare: () => void;
  onDelete?: () => void;
}) {
  const copy = useFeedCopy();
  const lang = useLang();
  const [menu, setMenu] = useState<"sheet" | "popover" | null>(null);
  const [report, setReport] = useState(false);
  const hold = useLongPress(() => setMenu("sheet"));
  useEffect(() => {
    if (menu === "popover") return pushBackLayer(() => setMenu(null));
  }, [menu]);
  const actions = (
    <>
      <MessageAction
        onClick={() => {
          setMenu(null);
          onShare();
        }}
      >
        <Share2 aria-hidden="true" /> {copy("share")}
      </MessageAction>
      {onDelete ? (
        <MessageAction
          danger
          onClick={() => {
            setMenu(null);
            onDelete();
          }}
        >
          <Trash2 aria-hidden="true" /> {copy("delete")}
        </MessageAction>
      ) : null}
      {!post.mine ? (
        <MessageAction
          onClick={() => {
            setMenu(null);
            setReport(true);
          }}
        >
          <Flag aria-hidden="true" /> {copy("report")}
        </MessageAction>
      ) : null}
    </>
  );
  return (
    <article
      className="feed-post min-w-0 border-b border-line py-5 sm:flex sm:gap-3"
      tabIndex={-1}
      onPointerDown={(event) => {
        if (
          !(event.target instanceof Element) ||
          !event.target.closest("a,button,input,textarea,video,audio,[role=button]")
        ) {
          hold.onPointerDown(event);
        }
      }}
      onPointerMove={hold.onPointerMove}
      onPointerUp={hold.onPointerUp}
      onPointerCancel={hold.onPointerCancel}
      onContextMenu={hold.onContextMenu}
    >
      <div className="mb-2 flex items-center gap-2 sm:hidden">
        <PersonFace name={post.author} image={post.authorImage} size={32} userId={post.authorId} />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{post.author}</p>
        <time dateTime={post.createdAt} className="shrink-0 text-xs tabular-nums text-faint">
          {when(post.createdAt, lang)}
        </time>
      </div>
      <div className="hidden sm:block">
        <PersonFace name={post.author} image={post.authorImage} size={36} userId={post.authorId} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 hidden items-baseline gap-2 sm:flex">
          <p className="truncate text-sm font-medium">{post.author}</p>
          <time dateTime={post.createdAt} className="shrink-0 text-xs tabular-nums text-faint">
            {when(post.createdAt, lang)}
          </time>
        </div>
        {replyToAuthor ? (
          <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
            <Quote className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{copy("replyingTo")} <bdi>{replyToAuthor}</bdi></span>
          </p>
        ) : null}
        {post.body ? <PostText body={post.body} /> : null}
        <PostAttachments
          files={post.files ?? []}
          urlFor={(file) => fileUrl(file.id)}
          onLike={onLike}
        />
        <div className="mt-2 flex items-center gap-1">
          <button
            type="button"
            className={cn(
              "press inline-flex h-11 items-center gap-1 rounded-lg px-2 text-xs",
              post.liked ? "text-[#e32650]" : "text-faint",
            )}
            aria-label={`${copy("likes")}, ${post.likes}`}
            onClick={onLike}
          >
            <Heart className={cn("size-3.5", post.liked && "fill-current")} />
            <span className="tabular-nums">{post.likes}</span>
          </button>
          {!post.parentId && onOpen ? (
            <button
              type="button"
              className="press inline-flex h-11 items-center gap-1 rounded-lg px-2 text-xs text-faint"
              aria-label={`${copy("replies")}, ${post.replies}`}
              onClick={onOpen}
            >
              <MessageCircle className="size-3.5" />
              <span className="tabular-nums">{post.replies}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="press inline-flex size-11 items-center justify-center rounded-lg text-faint"
            aria-label={copy("sharePost")}
            onClick={onShare}
          >
            <Share2 className="size-3.5" />
          </button>
          <button
            type="button"
            className="press inline-flex size-11 items-center justify-center rounded-lg text-faint hover:bg-subtle lg:hidden"
            aria-label={copy("postActions")}
            aria-haspopup="dialog"
            onClick={() => setMenu("sheet")}
          >
            <Ellipsis className="size-4" aria-hidden="true" />
          </button>
          <Popover.Root
            open={menu === "popover"}
            onOpenChange={(open) => setMenu(open ? "popover" : null)}
          >
            <Popover.Trigger
              type="button"
              className="press hidden size-11 items-center justify-center rounded-lg text-faint hover:bg-subtle lg:inline-flex"
              aria-label={copy("postActions")}
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                aria-label={copy("postActions")}
                align="start"
                sideOffset={6}
                collisionPadding={10}
                onEscapeKeyDown={(event) => event.stopPropagation()}
                className="z-[120] w-48 max-w-[calc(100vw-1.25rem)] rounded-2xl border border-line bg-elev p-1.5 text-fg shadow-[var(--shadow)]"
              >
                {actions}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>
      </div>
      {menu === "sheet" ? (
        <HoldSheet title={copy("post")} onClose={() => setMenu(null)}>
          {actions}
        </HoldSheet>
      ) : null}
      {report ? (
        <ReportDialog targetType="post" targetId={post.id} onClose={() => setReport(false)} />
      ) : null}
    </article>
  );
}

export function PostEditorDialog({
  open,
  onOpenChange,
  busy,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  children: ReactNode;
}) {
  const copy = useFeedCopy();
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="vv-sheet-scrim fixed inset-0 z-[60]" />
        <Dialog.Content
          className="vv-sheet vv-sheet--layout feed-editor-sheet fixed inset-x-0 bottom-0 z-[70] mx-auto flex max-h-[92dvh] w-full min-w-0 flex-col overflow-hidden sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("feed-write")?.focus();
          }}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <Dialog.Title className="font-semibold">{copy("newPost")}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-xs text-muted">
                {copy("editorDescription")}
              </Dialog.Description>
            </div>
            <Dialog.Close
              disabled={busy}
              aria-label={copy("closeEditor")}
              className="press grid size-11 place-items-center rounded-full hover:bg-subtle"
            >
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
