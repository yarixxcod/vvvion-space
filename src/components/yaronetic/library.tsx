import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Clapperboard, Gamepad2, List, Maximize2, Minimize2, Minus, Plus, Search, Share2, Trash2, Upload, X } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { toast } from "sonner";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { PersonFace } from "@/components/yaronetic/person-face";
import { getBearerToken } from "@/lib/auth/client";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { parseBookBytes, hydrateBookImages } from "@/lib/books/parse";
import { listShelf, removeShelfBook, saveShelfProgress, shareShelfBook } from "@/lib/books/shelf";
import { getAccess } from "@/lib/social/admin";
import { clearJump, readJump } from "@/lib/jump";
import { useCircleNest } from "@/lib/circle-history";
import { useEdgeBack } from "@/lib/gestures/use-edge-back";
import type { BookChapter, ShelfBook } from "@/lib/books/types";
import { previewPathPrefix } from "@/lib/preview-path-prefix";
import { Screen } from "@/components/yaronetic/screen";
import { Games } from "@/components/yaronetic/merge-game";
import { cn } from "@/lib/utils";
import { txNow, useTx } from "@/lib/lang";

const PAPERS = [
  { id: "day", label: { ru: "Бумага", en: "Paper", kk: "Қағаз" } },
  { id: "sepia", label: { ru: "Сепия", en: "Sepia", kk: "Сепия" } },
  { id: "night", label: { ru: "Ночь", en: "Night", kk: "Түн" } },
] as const;

type Paper = (typeof PAPERS)[number]["id"];

const SIZE_KEY = "yaronetic.readSize";
const PAPER_KEY = "yaronetic.readPaper";

export function Library() {
  const tx = useTx();
  const me = useCurrentUser();
  const [books, setBooks] = useState<ShelfBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ShelfBook | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [room, setRoom] = useState<"read" | "watch" | "play">("read");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "watch") setRoom("watch");
  }, []);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: Boolean(open) }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [open]);
  useCircleNest(Boolean(open), () => setOpen(null));

  useEffect(() => {
    if (!me) return;
    let dead = false;
    void getAccess()
      .then((access) => {
        if (!dead) setAdmin(access.role === "admin");
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [me]);

  async function share(book: ShelfBook) {
    try {
      const { token } = await shareShelfBook({ data: { id: book.id } });
      const prefix = previewPathPrefix(window.location.hostname, window.location.pathname) ?? "";
      const url = `${window.location.origin}${prefix}/b/${token}`;
      setShareUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        toast(tx({ ru: "Ссылка на книгу скопирована", en: "Book link copied", kk: "Кітап сілтемесі көшірілді" }));
      } catch {
        toast(tx({ ru: "Ссылка готова — скопируйте её", en: "The link is ready to copy", kk: "Сілтемені көшіруге болады" }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Не удалось создать ссылку", en: "Could not create the link", kk: "Сілтеме жасалмады" }));
    }
  }

  async function drop(book: ShelfBook) {
    if (!window.confirm(tx({ ru: `Убрать «${book.title}» с полки?`, en: `Remove “${book.title}” from the shelf?`, kk: `«${book.title}» кітабын сөреден алып тастау керек пе?` }))) return;
    try {
      await removeShelfBook({ data: { id: book.id } });
      toast(tx({ ru: "Книга убрана с полки", en: "Book removed from the shelf", kk: "Кітап сөреден алынды" }));
      if (open?.id === book.id) setOpen(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Не удалось убрать книгу", en: "Could not remove the book", kk: "Кітапты алып тастау мүмкін болмады" }));
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function refresh(q = debounced) {
    setBooks(await listShelf({ data: { q } }));
    setError(null);
  }

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    void listShelf({ data: { q: debounced } })
      .then((rows) => {
        if (!cancelled) {
          setBooks(rows);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError(tx({ ru: "Полка сейчас недоступна", en: "The bookshelf is unavailable", kk: "Кітап сөресі қазір қолжетімсіз" }));
      });
    return () => {
      cancelled = true;
    };
  }, [me, debounced, tx]);

  useEffect(() => {
    let dead = false;
    function take() {
      const jump = readJump();
      if (!jump?.book) return;
      const id = jump.book;
      clearJump();
      setRoom("read");
      void listShelf({ data: { q: "" } })
        .then((rows) => {
          if (dead) return;
          const book = rows.find((row) => row.id === id);
          if (book) setOpen(book);
        })
        .catch(() => undefined);
    }
    const bookId = new URLSearchParams(window.location.search).get("book");
    if (bookId && /^[A-Za-z0-9_-]{8,80}$/.test(bookId)) {
      void listShelf({ data: { q: "" } }).then(rows => { if (!dead) { const book = rows.find(row => row.id === bookId); if (book) { setRoom("read"); setOpen(book); } } }).catch(() => undefined);
    } else take();
    window.addEventListener("vvvion-jump", take);
    return () => {
      dead = true;
      window.removeEventListener("vvvion-jump", take);
    };
  }, []);

  if (!me) return null;

  if (open) {
    return (
      <Reader
        book={open}
        onClose={() => {
          setOpen(null);
          void refresh().catch(() => undefined);
        }}
        onDrop={
          open.removable
            ? async () => {
                await removeShelfBook({ data: { id: open.id } });
                setOpen(null);
                await refresh();
                toast(tx({ ru: "Книга убрана с общей полки", en: "Book removed from the shared shelf", kk: "Кітап ортақ сөреден алынды" }));
              }
            : undefined
        }
        onShare={() => void share(open)}
        onProgress={(chapter, ratio) => {
          setBooks((current) => current?.map((item) => (item.id === open.id ? { ...item, chapter, ratio } : item)) ?? current);
        }}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pt-3">
        <div role="tablist" aria-label={tx({ ru: "Читальня, смотрельня и игры", en: "Reading, videos and games", kk: "Оқу, бейне және ойындар" })} className="grid grid-cols-3 gap-1 rounded-[1.35rem] border border-line bg-bg p-1">
          <button
            type="button"
            role="tab"
            aria-selected={room === "read"}
            className={cn(
              "press flex h-[3.35rem] flex-col items-center justify-center rounded-2xl",
              room === "read" ? "bg-accent text-accent-fg" : "text-muted",
            )}
            onClick={() => setRoom("read")}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <BookOpen className="size-4" aria-hidden="true" />
              {tx({ ru: "Читальня", en: "Books", kk: "Кітаптар" })}
            </span>
            <span className={cn("text-xs leading-none", room === "read" ? "text-accent-fg/75" : "text-faint")}>{tx({ ru: "Книги на полке", en: "Books on the shelf", kk: "Сөредегі кітаптар" })}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={room === "watch"}
            className={cn(
              "press flex h-[3.35rem] flex-col items-center justify-center rounded-2xl",
              room === "watch" ? "bg-accent text-accent-fg" : "text-muted",
            )}
            onClick={() => setRoom("watch")}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Clapperboard className="size-4" aria-hidden="true" />
              {tx({ ru: "Смотрельня", en: "Videos", kk: "Бейнелер" })}
            </span>
            <span className={cn("text-xs leading-none", room === "watch" ? "text-accent-fg/75" : "text-faint")}>{tx({ ru: "Ролики здесь", en: "Watch here", kk: "Осы жерден көріңіз" })}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={room === "play"}
            className={cn(
              "press flex h-[3.35rem] flex-col items-center justify-center rounded-2xl",
              room === "play" ? "bg-accent text-accent-fg" : "text-muted",
            )}
            onClick={() => setRoom("play")}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Gamepad2 className="size-4" aria-hidden="true" />
              {tx({ ru: "Игры", en: "Games", kk: "Ойындар" })}
            </span>
            <span className={cn("text-xs leading-none", room === "play" ? "text-accent-fg/75" : "text-faint")}>{tx({ ru: "Мини-игры Arcade", en: "Arcade mini-games", kk: "Arcade мини-ойындары" })}</span>
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {room === "watch" ? (
          <Screen />
        ) : room === "play" ? (
          <Games />
        ) : (
          <Shelf
            books={books}
            error={error}
            query={query}
            onQuery={setQuery}
            onRetry={() => void refresh().catch(() => setError(tx({ ru: "Полка сейчас недоступна", en: "The bookshelf is unavailable", kk: "Кітап сөресі қазір қолжетімсіз" })))}
            onOpen={setOpen}
            onShare={(book) => void share(book)}
            onRemove={(book) => void drop(book)}
            canRemove={(book) => admin || book.ownerId === me?.id}
            onAdded={() => void refresh().catch(() => undefined)}
          />
        )}
      </div>
      {shareUrl ? <ShareLink url={shareUrl} onClose={() => setShareUrl(null)} /> : null}
    </div>
  );
}

function Shelf({
  books,
  error,
  query,
  onQuery,
  onRetry,
  onOpen,
  onShare,
  onRemove,
  canRemove,
  onAdded,
}: {
  books: ShelfBook[] | null;
  error: string | null;
  query: string;
  onQuery: (value: string) => void;
  onRetry: () => void;
  onOpen: (book: ShelfBook) => void;
  onShare: (book: ShelfBook) => void;
  onRemove: (book: ShelfBook) => void;
  canRemove: (book: ShelfBook) => boolean;
  onAdded: () => void;
}) {
  const tx = useTx();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function take(list: File[]) {
    if (!list.length || busy) return;
    setBusy(true);
    let saved = 0;
    for (const file of list.slice(0, 8)) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = await hydrateBookImages(bytes, parseBookBytes(bytes, file.name));
        await publishBook(file, parsed);
        saved += 1;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : tx({ ru: `«${file.name}» не открылась`, en: `Could not open “${file.name}”`, kk: `«${file.name}» ашылмады` }));
      }
    }
    setBusy(false);
    if (saved) {
      toast(saved === 1 ? tx({ ru: "Книга на общей полке", en: "Book added to the shared shelf", kk: "Кітап ортақ сөреге қосылды" }) : tx({ ru: `На общей полке новых книг: ${saved}`, en: `Books added to the shared shelf: ${saved}`, kk: `Ортақ сөреге қосылған кітап: ${saved}` }));
      onAdded();
    }
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-vv-upload=""
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void take([...event.dataTransfer.files]);
      }}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <h3 className="font-serif text-lg leading-tight tracking-tight">{tx({ ru: "Читальня", en: "Books", kk: "Кітаптар" })}</h3>
          <p className="mt-0.5 truncate text-xs text-muted">{tx({ ru: "EPUB, FB2, TXT и PDF · до 20 МБ", en: "EPUB, FB2, TXT and PDF · up to 20 MB", kk: "EPUB, FB2, TXT және PDF · 20 МБ-қа дейін" })}</p>
        </div>
        <button
          type="button"
          className="press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-2xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Upload className="size-4" />
          {busy ? tx({ ru: "Читаем файл…", en: "Reading file…", kk: "Файл оқылуда…" }) : tx({ ru: "На полку", en: "Add to shelf", kk: "Сөреге қосу" })}
        </button>
        <input
          ref={input}
          type="file"
          className="hidden"
          accept=".epub,.fb2,.fbz,.zip,.txt,.pdf,application/epub+zip,application/pdf,text/plain"
          multiple
          onChange={(event) => {
            const list = event.target.files;
            if (list?.length) void take([...list]);
            event.target.value = "";
          }}
        />
      </div>
      <label className="relative mx-4 mt-2 block">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
        <input
          id="shelf-search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={tx({ ru: "Поиск по названию", en: "Search by title", kk: "Атауы бойынша іздеу" })}
          className="field field-search"
          maxLength={80}
        />
      </label>
      {books === null && !error ? (
        <PageLoader fill />
      ) : (
        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-10"
          style={{
            maskImage: "linear-gradient(to bottom, transparent 0, #000 0.7rem, #000 calc(100% - 2.4rem), transparent 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 0.7rem, #000 calc(100% - 2.4rem), transparent 100%)",
          }}
        >
          {error ? (
            <div>
              <p className="text-sm text-danger"><FriendlyErrorText error={error} /></p>
              <button type="button" className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm" onClick={onRetry}>
                {tx({ ru: "Повторить", en: "Retry", kk: "Қайталау" })}
              </button>
            </div>
          ) : !books?.length ? (
            <div className="mx-auto mt-8 max-w-sm rounded-3xl border border-dashed border-line px-5 py-10 text-center">
              <BookOpen className="mx-auto size-6 text-muted" />
              <p className="mt-3 font-serif text-xl">{query.trim() ? tx({ ru: "Такого названия нет", en: "No matching titles", kk: "Мұндай атау табылмады" }) : tx({ ru: "Полка пуста", en: "The shelf is empty", kk: "Сөре бос" })}</p>
              <p className="mt-2 text-sm text-muted">
                {query.trim() ? tx({ ru: "Попробуйте другое слово из названия.", en: "Try another word from the title.", kk: "Атаудағы басқа сөзді қолданып көріңіз." }) : tx({ ru: "Положите книгу сюда или нажмите «На полку». Её увидят все.", en: "Drop a book here or choose “Add to shelf”. Everyone can see it.", kk: "Кітапты осында сүйреңіз немесе «Сөреге қосу» түймесін басыңыз. Оны бәрі көреді." })}
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-[repeat(auto-fill,minmax(140px,180px))] sm:justify-center">
              {books.map((book) => (
                <li key={book.id} className="relative">
                  <button type="button" className="press group w-full text-left" onClick={() => onOpen(book)}>
                    <Cover book={book} />
                    <p className="mt-2 line-clamp-2 text-sm font-medium">{book.title}</p>
                    <p className="truncate text-xs text-faint">{book.author || tx({ ru: "Автор не указан", en: "Author not listed", kk: "Авторы көрсетілмеген" })}</p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted">
                      {book.ownerName ? (
                        <>
                          <PersonFace name={book.ownerName} image={book.ownerImage} size={16} userId={book.ownerId} />
                          <span className="truncate">{tx({ ru: `От ${book.ownerName}`, en: `From ${book.ownerName}`, kk: `${book.ownerName} ұсынды` })}</span>
                        </>
                      ) : (
                        tx({ ru: "Общая полка", en: "Shared shelf", kk: "Ортақ сөре" })
                      )}
                    </p>
                  </button>
                  <button
                    type="button"
                    className="press absolute top-2 right-2 inline-flex size-11 items-center justify-center rounded-2xl border border-line bg-bg/85 text-fg"
                    aria-label={tx({ ru: `Поделиться «${book.title}»`, en: `Share “${book.title}”`, kk: `«${book.title}» кітабымен бөлісу` })}
                    onClick={() => onShare(book)}
                  >
                    <Share2 className="size-4" />
                  </button>
                  {canRemove(book) ? (
                    <button
                      type="button"
                      className="press absolute top-2 left-2 inline-flex size-11 items-center justify-center rounded-2xl border border-line bg-bg/85 text-fg"
                      aria-label={tx({ ru: `Убрать «${book.title}» с полки`, en: `Remove “${book.title}” from the shelf`, kk: `«${book.title}» кітабын сөреден алып тастау` })}
                      onClick={() => onRemove(book)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

async function publishBook(file: File, parsed: { title: string; author: string; language: string; format: string; cover: string; words: number; chapters: { title: string }[] }) {
  if (file.size > 20 * 1024 * 1024) throw new Error(txNow({ ru: "Книга больше 20 МБ", en: "Book exceeds 20 MB", kk: "Кітаптың көлемі 20 МБ-тан асады" }));
  if (file.size > 3_000_000) {
    await publishBookChunks(file, parsed);
    return;
  }
  const body = new FormData();
  body.set("file", file);
  body.set("title", parsed.title);
  body.set("author", parsed.author);
  body.set("language", parsed.language);
  body.set("format", parsed.format);
  body.set("cover", parsed.cover);
  body.set("words", String(parsed.words));
  body.set("chapters", String(parsed.chapters.length));
  const headers = new Headers();
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch("/api/books", { method: "POST", body, headers });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(payload?.message || txNow({ ru: "Не удалось поделиться книгой", en: "Could not share the book", kk: "Кітаппен бөлісу мүмкін болмады" }));
  }
}

async function publishBookChunks(file: File, parsed: { title: string; author: string; language: string; format: string; cover: string; words: number; chapters: { title: string }[] }) {
  const started = await bookPost({ op: "start", name: file.name, size: file.size });
  const id = typeof started.id === "string" ? started.id : "";
  if (!id) throw new Error(txNow({ ru: "Не удалось начать загрузку", en: "Could not start the upload", kk: "Жүктеп салу басталмады" }));
  try {
    const chunk = 1_200_000;
    let offset = 0;
    let index = 0;
    while (offset < file.size) {
      const raw = new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer());
      await bookPost({ op: "chunk", id, index, data: bytesToBase64(raw) });
      offset += raw.length;
      index += 1;
    }
    await bookPost({
      op: "finish",
      id,
      name: file.name,
      title: parsed.title,
      author: parsed.author,
      language: parsed.language,
      format: parsed.format,
      cover: parsed.cover,
      words: parsed.words,
      chapters: parsed.chapters.length,
    });
  } catch (error) {
    await bookPost({ op: "cancel", id }).catch(() => undefined);
    throw error;
  }
}

async function bookPost(body: unknown): Promise<{ id?: string; message?: string }> {
  const headers = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch("/api/books", { method: "POST", headers, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!response.ok) throw new Error(payload?.message || txNow({ ru: "Не удалось отправить книгу", en: "Could not upload the book", kk: "Кітапты жүктеп салу мүмкін болмады" }));
  return payload ?? {};
}

function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) text += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(text);
}

async function loadBytes(id: string, linkToken?: string): Promise<Uint8Array> {
  const headers = new Headers();
  if (!linkToken) {
    const token = getBearerToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  const url = linkToken ? `/api/books/shared/${linkToken}` : `/api/books/${id}`;
  const span = 1_500_000;
  const parts: Uint8Array[] = [];
  let start = 0;
  let total = 0;
  for (;;) {
    const next = new Headers(headers);
    next.set("Range", `bytes=${start}-${start + span - 1}`);
    const response = await fetch(url, { headers: next });
    if (response.status !== 206 && response.status !== 200) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new Error(payload?.message || txNow({ ru: "Книга не открылась", en: "Could not open the book", kk: "Кітап ашылмады" }));
    }
    const piece = new Uint8Array(await response.arrayBuffer());
    parts.push(piece);
    if (response.status === 200) break;
    const match = /\/(\d+)$/.exec(response.headers.get("content-range") || "");
    total = match ? Number(match[1]) : piece.length;
    start += piece.length;
    if (!piece.length || start >= total) break;
  }
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function Cover({ book }: { book: ShelfBook }) {
  const tx = useTx();
  const pct = book.chapters > 0 ? Math.round(((book.chapter + book.ratio) / book.chapters) * 100) : 0;
  const minutes = book.words > 40 ? Math.max(1, Math.round(book.words / 180)) : 0;
  return (
    <div className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-line bg-subtle shadow-[var(--shadow)]">
      {book.cover ? (
        <>
          <img src={book.cover} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-md" />
          <img src={book.cover} alt="" loading="lazy" className="relative z-[1] h-full w-full object-contain" />
        </>
      ) : (
        <div className="flex h-full flex-col justify-between p-3">
          <span className="text-xs tracking-widest text-faint uppercase">{book.format}</span>
          <span className="font-serif text-lg leading-tight text-balance">{book.title}</span>
          <span className="truncate text-xs text-muted">{book.author || tx({ ru: "без автора", en: "Unknown author", kk: "Авторы белгісіз" })}</span>
        </div>
      )}
      <span className="absolute top-2 left-2 z-[2] rounded-full bg-bg/80 px-2 py-0.5 text-xs tracking-wide text-muted uppercase">
        {book.format}
      </span>
      {minutes ? (
        <span className="absolute right-2 bottom-3 z-[2] rounded-full bg-bg/80 px-2 py-0.5 text-xs text-muted">~{minutes} {tx({ ru: "мин", en: "min", kk: "мин" })}</span>
      ) : null}
      <span className="absolute inset-x-0 bottom-0 z-[2] h-1 bg-fg/10">
        <span className="block h-full bg-accent" style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
    </div>
  );
}

export function Reader({
  book,
  onClose,
  onDrop,
  onShare,
  onProgress,
  linkToken,
  closeLabel,
}: {
  book: ShelfBook;
  onClose: () => void;
  onDrop?: () => Promise<void>;
  onShare?: () => void;
  onProgress: (chapter: number, ratio: number) => void;
  linkToken?: string;
  closeLabel?: string;
}) {
  const tx = useTx();
  const scroller = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const edge = useEdgeBack(true, onClose);
  const [full, setFull] = useState(false);
  const [chapters, setChapters] = useState<BookChapter[] | null>(null);
  const [pdfUrl, setPdfUrl] = useState("");
  const [index, setIndex] = useState(book.chapter);
  const [size, setSize] = useState(readSize);
  const [paper, setPaper] = useState<Paper>(readPaper);
  const [contents, setContents] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [fail, setFail] = useState("");
  const saveTimer = useRef(0);

  const restored = useRef(false);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  async function toggleFull() {
    const el = root.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      toast.error(tx({ ru: "Полный экран недоступен", en: "Full screen is unavailable", kk: "Толық экран режимі қолжетімсіз" }));
    }
  }

  useEffect(() => {
    let cancelled = false;
    let url = "";
    void loadBytes(book.id, linkToken)
      .then(async (bytes) => {
        if (cancelled) return;
        if (book.format === "pdf") {
          const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          url = URL.createObjectURL(new Blob([copy], { type: "application/pdf" }));
          if (cancelled) {
            URL.revokeObjectURL(url);
            return;
          }
          setPdfUrl(url);
          setChapters([]);
          return;
        }
        const parsed = await hydrateBookImages(bytes, parseBookBytes(bytes, book.fileName));
        if (cancelled) return;
        setChapters(parsed.chapters);
        setIndex(Math.min(book.chapter, Math.max(parsed.chapters.length - 1, 0)));
      })
      .catch((err) => {
        if (!cancelled) setFail(err instanceof Error ? err.message : txNow({ ru: "Книга не открылась", en: "Could not open the book", kk: "Кітап ашылмады" }));
      });
    if (!linkToken) {
      void saveShelfProgress({ data: { id: book.id, chapter: book.chapter, ratio: book.ratio } }).catch(() => undefined);
    }
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [book.id, book.chapter, book.fileName, book.format, book.ratio, linkToken]);

  useEffect(() => {
    if (!chapters || book.format === "pdf" || restored.current) return;
    const el = scroller.current;
    if (!el) return;
    restored.current = true;
    const apply = () => {
      const max = el.scrollHeight - el.clientHeight;
      el.scrollTop = Math.max(0, max * book.ratio);
    };
    apply();
    const frame = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(frame);
  }, [book.format, book.ratio, chapters]);

  function remember(nextIndex: number, ratio: number) {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      if (!linkToken) {
        void saveShelfProgress({ data: { id: book.id, chapter: nextIndex, ratio } }).catch(() => undefined);
      }
      onProgress(nextIndex, ratio);
    }, 350);
  }

  function go(next: number) {
    if (!chapters || next < 0 || next >= chapters.length) return;
    setIndex(next);
    setContents(false);
    const el = scroller.current;
    if (el) el.scrollTop = 0;
    remember(next, 0);
  }

  const chapter = chapters?.[index];

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col bg-bg" {...edge} style={edge.style}>
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <button type="button" className="press inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm text-muted" onClick={onClose}>
          <ChevronLeft className="size-4" />
          {closeLabel ?? tx({ ru: "Полка", en: "Shelf", kk: "Сөре" })}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{book.title}</p>
          <p className="truncate text-xs text-faint">{book.author || book.format.toUpperCase()}</p>
        </div>
        {book.format === "pdf" ? null : (
          <>
            <button type="button" className="press inline-flex size-10 items-center justify-center rounded-xl border border-line" aria-label={tx({ ru: "Уменьшить шрифт", en: "Decrease text size", kk: "Қаріпті кішірейту" })} onClick={() => setSize(storeSize(size - 1))}>
              <Minus className="size-4" />
            </button>
            <button type="button" className="press inline-flex size-10 items-center justify-center rounded-xl border border-line" aria-label={tx({ ru: "Увеличить шрифт", en: "Increase text size", kk: "Қаріпті үлкейту" })} onClick={() => setSize(storeSize(size + 1))}>
              <Plus className="size-4" />
            </button>
            {chapters && chapters.length > 1 ? (
              <button type="button" className="press inline-flex size-10 items-center justify-center rounded-xl border border-line" aria-label={tx({ ru: "Оглавление", en: "Table of contents", kk: "Мазмұны" })} onClick={() => setContents((value) => !value)}>
                <List className="size-4" />
              </button>
            ) : null}
          </>
        )}
        <button
          type="button"
          className="press inline-flex size-10 items-center justify-center rounded-xl border border-line"
          aria-label={full ? tx({ ru: "Выйти из полного экрана", en: "Exit full screen", kk: "Толық экраннан шығу" }) : tx({ ru: "На весь экран", en: "Enter full screen", kk: "Толық экранға өту" })}
          onClick={() => void toggleFull()}
        >
          {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        {onShare ? (
          <button type="button" className="press inline-flex size-10 items-center justify-center rounded-xl border border-line" aria-label={tx({ ru: "Поделиться книгой", en: "Share book", kk: "Кітаппен бөлісу" })} onClick={onShare}>
            <Share2 className="size-4" />
          </button>
        ) : null}
        {onDrop ? (
          <button type="button" className="press inline-flex size-10 items-center justify-center rounded-xl border border-line text-danger" aria-label={tx({ ru: "Убрать с полки", en: "Remove from shelf", kk: "Сөреден алып тастау" })} onClick={() => setConfirm(true)}>
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </header>
      {confirm ? (
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <p className="text-sm">{tx({ ru: "Убрать книгу у всех?", en: "Remove the book for everyone?", kk: "Кітапты барлығы үшін алып тастау керек пе?" })}</p>
          <div className="flex gap-2">
            <button type="button" className="press h-9 rounded-xl px-3 text-sm" onClick={() => setConfirm(false)}>
              {tx({ ru: "Нет", en: "No", kk: "Жоқ" })}
            </button>
            <button type="button" className="press h-9 rounded-xl bg-danger px-3 text-sm font-medium text-bg" onClick={() => void onDrop?.()}>
              {tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}
            </button>
          </div>
        </div>
      ) : null}
      {book.format === "pdf" ? null : (
        <div className="flex gap-1 px-3 pt-2">
          {PAPERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn("press h-8 flex-1 rounded-xl text-xs", paper === item.id ? "bg-subtle text-fg" : "text-muted")}
              onClick={() => {
                setPaper(item.id);
                try {
                  localStorage.setItem(PAPER_KEY, item.id);
                } catch {
                  /* ignore */
                }
              }}
            >
              {tx(item.label)}
            </button>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {fail ? <p className="p-4 text-sm text-danger">{fail}</p> : null}
        {book.format === "pdf" && pdfUrl ? (
          <iframe title={book.title} src={pdfUrl} className="h-full w-full bg-bg" />
        ) : (
          <div
            ref={scroller}
            className={cn("h-full overflow-y-auto", paper === "sepia" ? "paper-sepia" : paper === "night" ? "paper-night" : "paper-day")}
            onScroll={(event) => {
              const el = event.currentTarget;
              const max = el.scrollHeight - el.clientHeight;
              const ratio = max <= 0 ? 1 : el.scrollTop / max;
              remember(index, Math.min(1, Math.max(0, ratio)));
            }}
          >
            {chapter ? (
              <article
                className="reader-sheet mx-auto max-w-2xl px-5 py-8"
                style={{ fontSize: `${size}px` }}
                dangerouslySetInnerHTML={{ __html: chapter.html }}
              />
            ) : fail ? null : (
              <PageLoader fill />
            )}
          </div>
        )}
        {contents && chapters ? (
          <div className="absolute inset-0 overflow-y-auto bg-elev">
            <ul className="space-y-1 p-3">
              {chapters.map((item, itemIndex) => (
                <li key={`${item.title}-${itemIndex}`}>
                  <button
                    type="button"
                    className={cn("press w-full rounded-xl px-3 py-2 text-left text-sm", itemIndex === index ? "bg-subtle text-fg" : "text-muted")}
                    onClick={() => go(itemIndex)}
                  >
                    <span className="mr-2 text-xs text-faint tabular-nums">{itemIndex + 1}</span>
                    {item.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {chapters && chapters.length > 1 ? (
        <footer className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
          <button type="button" className="press inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm disabled:opacity-30" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeft className="size-4" />
            {tx({ ru: "Назад", en: "Back", kk: "Артқа" })}
          </button>
          <p className="text-xs text-faint tabular-nums">
            {index + 1} / {chapters.length}
          </p>
          <button
            type="button"
            className="press inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm disabled:opacity-30"
            disabled={index >= chapters.length - 1}
            onClick={() => go(index + 1)}
          >
            {tx({ ru: "Дальше", en: "Next", kk: "Келесі" })}
            <ChevronRight className="size-4" />
          </button>
        </footer>
      ) : null}
    </div>
  );
}

function readSize(): number {
  if (typeof localStorage === "undefined") return 19;
  const raw = Number(localStorage.getItem(SIZE_KEY));
  return raw >= 16 && raw <= 26 ? raw : 19;
}

function storeSize(value: number): number {
  const next = Math.min(26, Math.max(16, value));
  try {
    localStorage.setItem(SIZE_KEY, String(next));
  } catch {
    /* ignore */
  }
  return next;
}

function ShareLink({ url, onClose }: { url: string; onClose: () => void }) {
  const tx = useTx();
  return (
    <div className="vv-sheet-scrim fixed inset-0 z-[75] flex items-end justify-center sm:items-center" role="presentation" onClick={onClose}>
      <div
        className="vv-sheet w-full max-w-md p-4"
        role="dialog"
        aria-modal="true"
        aria-label={tx({ ru: "Ссылка на книгу", en: "Book link", kk: "Кітап сілтемесі" })}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-medium">{tx({ ru: "Ссылка на книгу", en: "Book link", kk: "Кітап сілтемесі" })}</h2>
            <p className="mt-1 text-sm text-muted">{tx({ ru: "Открывается наша читалка. Книга остаётся на полке.", en: "The link opens the reader. The book stays on the shelf.", kk: "Сілтеме оқу құралын ашады. Кітап сөреде қалады." })}</p>
          </div>
          <button type="button" className="press hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-line text-muted md:inline-flex" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}>
            <X className="size-4" />
          </button>
        </div>
        <input readOnly className="field mt-3 font-mono text-xs" value={url} aria-label={tx({ ru: "Ссылка", en: "Link", kk: "Сілтеме" })} onFocus={(event) => event.currentTarget.select()} />
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className="press hidden h-11 rounded-2xl border border-line px-4 text-sm md:inline-flex" onClick={onClose}>
            {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
          </button>
          <button
            type="button"
            className="press h-11 rounded-2xl bg-accent px-4 text-sm font-medium text-accent-fg"
            onClick={() => {
              void navigator.clipboard.writeText(url).then(
                () => toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" })),
                () => toast(tx({ ru: "Не удалось скопировать — выделите адрес", en: "Could not copy. Select the link to copy it manually.", kk: "Көшірілмеді. Сілтемені белгілеп, қолмен көшіріңіз." })),
              );
            }}
          >
            {tx({ ru: "Копировать", en: "Copy", kk: "Көшіру" })}
          </button>
        </div>
      </div>
    </div>
  );
}

function readPaper(): Paper {
  if (typeof localStorage === "undefined" || typeof document === "undefined") return "night";
  const raw = localStorage.getItem(PAPER_KEY);
  if (raw === "sepia" || raw === "night" || raw === "day") return raw;
  return document.documentElement.classList.contains("light") ? "day" : "night";
}
