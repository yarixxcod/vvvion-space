import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Archive, ArrowDownUp, Check, ChevronLeft, ChevronRight, CloudUpload, Download, FileUp, Folder, FolderInput, FolderOpen, FolderPlus, FolderUp, HardDrive, LayoutGrid, Link2, List, Monitor, MoreHorizontal, PackageOpen, Pencil, Play, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { appHas } from "@/lib/app-bridge";
import { useCircleNest } from "@/lib/circle-history";
import { documentKind, isSiteAsset } from "@/lib/files/document-kind";
import { readSiteAsset } from "@/lib/files/documents.fn";
import { arrange, sortOf, type StorageOrder, type StorageSort } from "@/lib/files/shelf";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { bumpFileStamp, dropTags, withStamp } from "@/lib/music/load";
import { isMusicFile, musicBits } from "@/lib/music/tags";
import { isPage, nativeSite, nativeView } from "@/lib/native-view";
import { entryName, siblingName } from "@/lib/social/mega-plan";
import { confirmMegaStamp, megaFileUrl, MegaFinishError, stampMegaFile, uploadMegaFile } from "@/lib/social/mega-upload";
import { changeStorage, readStorage, type FileJob, type StorageItem, type StoragePlace, type StorageRoom, type StorageShelf } from "@/lib/social/storage.fn";
import { uiLocale } from "@/lib/ui-format";
import { DocumentEditor } from "./document-editor";
import { FileEditor, type AudioPatch } from "./file-editor";
import { FileFace } from "./file-tile";
import { MegaUrlImport } from "./mega-url-import";
import { musicActions } from "./music-actions";
import { forgetTrack, openAlbum, useTrackInfo } from "./music-dock";
import { PageLoader } from "./page-loader";
import { ProgressRing } from "./progress-ring";
import { SectionUnavailable } from "./section-unavailable";
import { usePace } from "./send-card";
import { ShareBox } from "./share-box";
import { SitePreview, type SiteSource } from "./site-preview";
import { sizeLabel } from "./upload-meter";
import { VerifyMailButton } from "./verify-mail";
import { VubleIcon } from "./vuble-coin";
import type { Tick } from "@/lib/files/stream-out";
import "./disk.css";

const FilePreview = lazy(() => import("./chat-file-preview"));
const FILE_MAX = 2 * 1024 * 1024 * 1024;

type Copy = { ru: string; en: string; kk: string };
type Over =
  | { kind: "add" } | { kind: "look" } | { kind: "folder" } | { kind: "buy" }
  | { kind: "item"; item: StorageItem } | { kind: "name"; item: StorageItem } | { kind: "move"; items: StorageItem[] } | { kind: "drop"; items: StorageItem[] }
  | { kind: "pack"; items: StorageItem[] } | { kind: "share"; item: StorageItem | null };
type Sending = { id: string; file: File; folder: string | null; name: string; ratio: number; tick?: Tick; problem?: string; stop: AbortController };

const placeOf = (item: StorageItem, fallback: StoragePlace) => item.place ?? fallback;
const urlOf = (place: StoragePlace, item: StorageItem) => withStamp(place === "mega" ? megaFileUrl(item.id, "view") : `/api/disk/${item.id}`, item.id);
const smallOf = (place: StoragePlace, item: StorageItem) => `/api/${place}/${item.id}?small=1`;
const songOf = (item: StorageItem) => !item.folder && isMusicFile(item.name, item.mime);
const say = (error: unknown, fallback: Copy) => localizeKnownUiError(error, readUiLang()) ?? (error instanceof Error && error.message && readUiLang() === "ru" ? error.message : txNow(fallback));

async function ask<T = { ok: true }>(action: string, more: Record<string, unknown> = {}): Promise<T> {
  return JSON.parse((await changeStorage({ data: { action, ...more } })).json) as T;
}
const shelfOf = async (place: StoragePlace, folder: string | null) => JSON.parse((await readStorage({ data: { place, folder } })).json) as StorageShelf;

function save(place: StoragePlace, item: StorageItem) {
  const link = document.createElement("a");
  link.href = `/api/${place}/${item.id}?dl=1`;
  link.download = item.name;
  link.click();
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const tx = useTx();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => pushBackLayer(onClose), [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); before?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="vv-sheet-scrim fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-4" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="vv-sheet sd-sheet w-full max-w-md outline-none" onClick={(event) => event.stopPropagation()}>
        <header><h2>{title}</h2><button type="button" className="press sd-round" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X /></button></header>
        {children}
      </div>
    </div>, document.body);
}
function Row({ icon, label, note, danger, disabled, onClick }: { icon: ReactNode; label: string; note?: string; danger?: boolean; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="press sd-act" data-danger={danger || undefined} disabled={disabled} onClick={onClick}>{icon}<span><b>{label}</b>{note ? <small>{note}</small> : null}</span></button>;
}
function NameForm({ first, button, onDone }: { first: string; button: string; onDone: (name: string) => void }) {
  const tx = useTx();
  const [name, setName] = useState(first);
  return <form className="sd-name" onSubmit={(event) => { event.preventDefault(); if (name.trim() && name.trim() !== first) onDone(name.trim()); }}>
    <input className="field" autoFocus maxLength={75} value={name} aria-label={tx({ ru: "Название", en: "Name", kk: "Атауы" })} onChange={(event) => setName(event.target.value.replace(/[/\\]/g, ""))} />
    <button type="submit" className="press wp-button wp-primary" disabled={!name.trim()}>{button}</button>
  </form>;
}

/** The picture of a file: a small copy, the cover of a song or its kind. */
function Art({ place, item, cover }: { place: StoragePlace; item: StorageItem; cover?: string | null }) {
  if (item.folder) return <span className="sd-art" data-sort="folder"><Folder /></span>;
  const kind = sortOf(item);
  return <span className="sd-art" data-sort={kind}><FileFace name={item.name} mime={item.mime} src={cover ?? (kind === "picture" ? smallOf(place, item) : null)} /></span>;
}

type EntryProps = { place: StoragePlace; item: StorageItem; tile: boolean; on: boolean; picking: boolean; onOpen: (item: StorageItem) => void; onPick: (item: StorageItem) => void; onMore: (item: StorageItem) => void };
/** One file or folder. A song shows its own name, singer and cover. */
const Entry = memo(function Entry(props: EntryProps) {
  return songOf(props.item) ? <SongEntry {...props} /> : <PlainEntry {...props} />;
});
function SongEntry(props: EntryProps) {
  const { row, info } = useTrackInfo(urlOf(props.place, props.item), props.item.name);
  return <PlainEntry {...props} box={(node) => { row.current = node; }} title={info?.title || props.item.name.replace(/\.[^.]+$/, "")} about={[info?.artist, musicBits(info, props.item.size)].filter(Boolean).join(" · ")} cover={info?.cover} />;
}
function PlainEntry({ place, item, tile, on, picking, onOpen, onPick, onMore, title, about, cover, box }: EntryProps & { title?: string; about?: string; cover?: string | null; box?: (node: HTMLElement | null) => void }) {
  const tx = useTx();
  const lang = useLang();
  const hold = useRef(0);
  const held = useRef(false);
  const note = about || (item.folder ? tx({ ru: `Файлов: ${item.count ?? 0}`, en: `Items: ${item.count ?? 0}`, kk: `Файл: ${item.count ?? 0}` })
    : [sizeLabel(item.size, lang), item.at ? new Date(item.at).toLocaleDateString(uiLocale(lang), { day: "numeric", month: "short" }) : "", item.parentName].filter(Boolean).join(" · "));
  return (
    <li ref={box} className="sd-item" data-tile={tile || undefined} data-on={on || undefined}>
      <button type="button" className="press sd-open" aria-pressed={picking ? on : undefined}
        onPointerDown={(event) => { if (event.pointerType === "mouse") return; held.current = false; hold.current = window.setTimeout(() => { held.current = true; onPick(item); }, 420); }}
        onPointerUp={() => window.clearTimeout(hold.current)} onPointerCancel={() => window.clearTimeout(hold.current)} onPointerLeave={() => window.clearTimeout(hold.current)}
        onContextMenu={(event) => { event.preventDefault(); if (!held.current && !picking) onMore(item); }}
        onClick={() => { if (held.current) { held.current = false; return; } if (picking) onPick(item); else onOpen(item); }}>
        <Art place={place} item={item} cover={cover} />
        <span className="sd-text"><strong>{title || item.name}</strong><small>{item.link ? <Link2 aria-hidden /> : null}<span>{note}</span></small></span>
      </button>
      <button type="button" className="press sd-pick" aria-pressed={on} aria-label={`${on ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алу" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })}: ${item.name}`} onClick={() => onPick(item)}><Check /></button>
      {picking ? null : <button type="button" className="press sd-more" aria-label={`${tx({ ru: "Действия", en: "Actions", kk: "Әрекеттер" })}: ${item.name}`} onClick={() => onMore(item)}><MoreHorizontal /></button>}
    </li>
  );
}

function Space({ shelf, onBuy, onShare }: { shelf: StorageShelf; onBuy: () => void; onShare: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const mega = shelf.place === "mega";
  const part = shelf.quota > 0 ? Math.min(1, shelf.used / shelf.quota) : 0;
  if (mega && !shelf.active) return (
    <section className="sd-space" data-place="mega">
      <span className="sd-badge"><HardDrive /></span>
      <div className="sd-lead"><strong>{tx({ ru: `${sizeLabel(shelf.quota, lang)} для ваших файлов`, en: `${sizeLabel(shelf.quota, lang)} for your files`, kk: `Файлдарыңызға ${sizeLabel(shelf.quota, lang)}` })}</strong>
        <p>{shelf.until ? tx({ ru: "Срок вышел. Файлы можно скачать, загрузка откроется после продления.", en: "The time is over. Files can be downloaded; renew to upload.", kk: "Мерзімі бітті. Файлдарды жүктеп алуға болады." }) : tx({ ru: "Фильмы, архивы, музыка и папки в папках.", en: "Films, archives, music and folders in folders.", kk: "Фильм, мұрағат, музыка және қалта ішіндегі қалта." })}</p></div>
      {shelf.verified ? <button type="button" className="press wp-button wp-primary sd-wide" disabled={!shelf.ready} onClick={onBuy}><VubleIcon />{tx({ ru: `${shelf.days} дней за ${shelf.price} вублей`, en: `${shelf.days} days for ${shelf.price} vubles`, kk: `${shelf.days} күн: ${shelf.price} вубль` })}</button> : <VerifyMailButton onVerified={onBuy} />}
    </section>
  );
  return (
    <section className="sd-space" data-place={shelf.place}>
      <span className="sd-ring" style={{ "--part": part } as CSSProperties} data-full={part > .92 || undefined}><b>{Math.round(part * 100)}%</b></span>
      <div className="sd-lead">
        <strong>{tx({ ru: `${sizeLabel(shelf.used, lang)} из ${sizeLabel(shelf.quota, lang)}`, en: `${sizeLabel(shelf.used, lang)} of ${sizeLabel(shelf.quota, lang)}`, kk: `${sizeLabel(shelf.quota, lang)} ішінен ${sizeLabel(shelf.used, lang)}` })}</strong>
        <p>{mega ? tx({ ru: "Ваши файлы", en: "Your files", kk: "Сіздің файлдарыңыз" }) + (shelf.until ? tx({ ru: " · до ", en: " · until ", kk: " · мерзімі " }) + new Date(shelf.until).toLocaleDateString(uiLocale(lang), { day: "numeric", month: "long" }) : "")
          : tx({ ru: "Сюда сами попадают файлы, которые вы прислали ИИ, и всё, что он сделал.", en: "Files you send to the AI and everything it makes land here on their own.", kk: "ЖИ-ге жіберген файлдар мен ол жасағанның бәрі осында өзі түседі." })}</p>
      </div>
      <div className="sd-buttons">
        <button type="button" className="press" onClick={onBuy}><Plus />{mega ? tx({ ru: "Продлить", en: "Extend", kk: "Ұзарту" }) : tx({ ru: "Больше места", en: "More space", kk: "Көбірек орын" })}</button>
        {mega ? null : <button type="button" className="press" onClick={onShare}><Link2 />{shelf.share ? tx({ ru: "Ссылка открыта", en: "Link is open", kk: "Сілтеме ашық" }) : tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })}</button>}
      </div>
    </section>
  );
}

function MoveList({ place, items, here, onDone }: { place: StoragePlace; items: StorageItem[]; here: string | null; onDone: (to: string | null) => void }) {
  const tx = useTx();
  const [rooms, setRooms] = useState<StorageRoom[] | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let gone = false;
    readStorage({ data: { place, folders: true } }).then(({ json }) => { if (!gone) setRooms((JSON.parse(json) as { folders: StorageRoom[] }).folders); }, (error) => { if (!gone) setProblem(say(error, { ru: "Папки не открылись", en: "Could not load folders", kk: "Қалталар ашылмады" })); });
    return () => { gone = true; };
  }, [place]);
  if (problem) return <p className="sd-note">{problem}</p>;
  if (!rooms) return <PageLoader compact />;
  // A folder does not go into itself or into what is inside it.
  const own = new Set(items.filter((item) => item.folder).map((item) => item.id));
  let closed = -1;
  const open = rooms.filter((room) => {
    if (closed >= 0 && room.depth > closed) return false;
    closed = own.has(room.id) ? room.depth : -1;
    return !own.has(room.id);
  });
  const line = (id: string | null, name: string, depth: number) => (
    <button key={id ?? "top"} type="button" className="press sd-act" disabled={id === here} style={{ paddingInlineStart: `${.75 + Math.min(depth, 6) * 1.1}rem` }} onClick={() => onDone(id)}>
      {id ? <Folder /> : <HardDrive />}<span><b>{name}</b>{id === here ? <small>{tx({ ru: "Сейчас здесь", en: "It is here", kk: "Қазір осында" })}</small> : null}</span>
    </button>
  );
  return <div className="sd-list">{line(null, place === "mega" ? tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" }) : tx({ ru: "Диск", en: "Disk", kk: "Диск" }), 0)}{open.map((room) => line(room.id, room.name, room.depth + 1))}</div>;
}

function BackStep({ onBack }: { onBack: () => void }) { useCircleNest(true, onBack); return null; }

/** Both places of the person behind one face. The Disk belongs to the AI, the Megadisk to the person. */
export function Disk() {
  const tx = useTx();
  const lang = useLang();
  const [place, setPlace] = useState<StoragePlace>("disk");
  const [ways, setWays] = useState<Record<StoragePlace, { id: string; name: string }[]>>({ disk: [], mega: [] });
  const [shelves, setShelves] = useState<Record<string, StorageShelf>>({});
  const [problem, setProblem] = useState<unknown>(null);
  const [order, setOrder] = useState<StorageOrder>("new");
  const [tiles, setTiles] = useState(false);
  const [filter, setFilter] = useState<"all" | "sent" | "made" | StorageSort>("all");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<StorageItem[] | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [view, setView] = useState<{ place: StoragePlace; item: StorageItem } | null>(null);
  const [edit, setEdit] = useState<{ place: StoragePlace; item: StorageItem; as: "text" | "tags" } | null>(null);
  const [site, setSite] = useState<{ place: StoragePlace; folder: string | null; entry?: string; name: string } | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [job, setJob] = useState<FileJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [over2, setDrag] = useState(false);
  const [rev, setRev] = useState(0);
  const files = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  /** Three files at once: small ones do not wait for each other. */
  const lines = useRef<Promise<unknown>[]>([Promise.resolve(), Promise.resolve(), Promise.resolve()]);
  const shift = useRef(0);
  const pace = usePace();

  const way = ways[place];
  const folder = way.at(-1)?.id ?? null;
  const at = `${place}/${folder ?? ""}`;
  const shelf = shelves[at];
  const now = useRef({ place, folder });
  now.current = { place, folder };

  useEffect(() => {
    try {
      const asked = new URLSearchParams(window.location.search).get("view");
      if (asked === "mega" || (!asked && localStorage.getItem("vvvion.storage.place") === "mega")) setPlace("mega");
      const kept = localStorage.getItem("vvvion.storage.order");
      if (kept === "name" || kept === "size" || kept === "kind") setOrder(kept);
      setTiles(localStorage.getItem("vvvion.storage.tiles") === "1");
    } catch { /* private mode */ }
  }, []);
  const keep = (name: string, value: string) => { try { localStorage.setItem(`vvvion.storage.${name}`, value); } catch { /* private mode */ } };

  const load = useCallback(async (where: StoragePlace = now.current.place, inside: string | null = now.current.folder) => {
    try {
      const next = await shelfOf(where, inside);
      setShelves((old) => ({ ...old, [`${where}/${inside ?? ""}`]: next }));
      if (inside) setWays((old) => (old[where].at(-1)?.id === inside ? { ...old, [where]: next.crumbs } : old));
      if (now.current.place === where) setProblem(null);
    } catch (error) {
      // Someone removed this folder: the top is shown.
      if (inside && error instanceof Error && /не найден/i.test(error.message)) setWays((old) => ({ ...old, [where]: [] }));
      else if (now.current.place === where) setProblem(error);
    }
  }, []);
  useEffect(() => { void load(place, folder); }, [load, place, folder]);

  const clean = () => { setChosen(new Set()); setFilter("all"); };
  const climb = useCallback((depth: number) => { setWays((old) => ({ ...old, [now.current.place]: old[now.current.place].slice(0, depth) })); setChosen(new Set()); setFilter("all"); }, []);
  function turn(next: StoragePlace) { setPlace(next); keep("place", next); clean(); setQuery(""); setFound(null); setProblem(null); }

  useEffect(() => {
    const words = query.trim();
    if (words.length < 2) { setFound(null); return; }
    let gone = false;
    const timer = window.setTimeout(() => {
      readStorage({ data: { place: "find", q: words } }).then(({ json }) => { if (!gone) setFound((JSON.parse(json) as { items: StorageItem[] }).items); }, (error) => { if (!gone) toast.error(say(error, { ru: "Поиск не ответил", en: "Search did not answer", kk: "Іздеу жауап бермеді" })); });
    }, 250);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [query, rev]);

  const nested = Boolean(way.length || view || edit || site);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: nested }));
    return () => { window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false })); };
  }, [nested]);

  /** One change at a time; the open folder is read again after it. */
  async function change(work: () => Promise<unknown>, fallback: Copy): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try { await work(); return true; }
    catch (error) { toast.error(say(error, fallback)); return false; }
    finally { setBusy(false); setRev((value) => value + 1); await load(); }
  }

  // ---------- long work with archives ----------
  const jobId = job?.state === "work" ? job.id : null;
  useEffect(() => {
    if (!jobId) return;
    let gone = false, timer = 0, lost = 0;
    const look = () => {
      ask<FileJob>("job", { id: jobId }).then((next) => {
        if (gone) return;
        lost = 0;
        setJob(next);
        if (next.state === "work") { timer = window.setTimeout(look, 900); return; }
        if (next.state === "done") toast.success(txNow(next.kind === "pack" ? { ru: "Архив собран", en: "The archive is ready", kk: "Мұрағат дайын" } : next.kind === "unpack" ? { ru: "Архив распакован", en: "The archive is unpacked", kk: "Мұрағат ашылды" } : { ru: "Скопировано на Мегадиск", en: "Copied to the Megadisk", kk: "Мегадискіге көшірілді" }));
        void load(next.place, now.current.place === next.place ? now.current.folder : null);
        if (next.state === "done") timer = window.setTimeout(() => setJob(null), 1600);
      }, () => { if (!gone && ++lost < 20) timer = window.setTimeout(look, 2500); });
    };
    timer = window.setTimeout(look, 500);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [jobId, load]);
  const start = (action: string, more: Record<string, unknown>) => void change(async () => { setJob(await ask<FileJob>(action, more)); setChosen(new Set()); }, { ru: "Не получилось начать", en: "Could not start", kk: "Басталмады" });

  // ---------- sending ----------
  const note = (id: string, part: Partial<Sending>) => setSending((all) => all.map((one) => (one.id === id ? { ...one, ...part } : one)));
  function carry(one: Sending) {
    const way = shift.current++ % lines.current.length;
    lines.current[way] = lines.current[way]!.then(async () => {
      if (one.stop.signal.aborted) return;
      try {
        await uploadMegaFile(new File([one.file], one.name, { type: one.file.type, lastModified: one.file.lastModified }), one.folder, (tick) => note(one.id, { ratio: tick.ratio, tick }), one.stop.signal);
        note(one.id, { ratio: 1 });
        await load("mega", one.folder);
        window.setTimeout(() => setSending((all) => all.filter((row) => row.id !== one.id)), 700);
      } catch (error) {
        if (!one.stop.signal.aborted) note(one.id, { problem: error instanceof MegaFinishError ? txNow({ ru: "Файл загружен, но не сохранился. Повторите", en: "Uploaded but not saved. Try again", kk: "Жүктелді, бірақ сақталмады" }) : say(error, { ru: "Файл не загрузился", en: "Upload failed", kk: "Файл жүктелмеді" }) });
      }
    });
  }
  function send(list: { file: File; folder: string | null; taken: Set<string> }[]) {
    const fresh: Sending[] = [];
    for (const { file, folder: into, taken } of list) {
      if (file.size < 1 || file.size > FILE_MAX) { toast.error(`${file.name}: ${tx({ ru: "пустой или больше 2 ГБ", en: "empty or larger than 2 GB", kk: "бос немесе 2 ГБ-тан үлкен" })}`); continue; }
      let name: string;
      try { name = siblingName(entryName(file.name), taken); } catch { name = siblingName("file", taken); }
      taken.add(name);
      fresh.push({ id: crypto.randomUUID(), file, folder: into, name, ratio: 0, stop: new AbortController() });
    }
    setSending((all) => [...all, ...fresh]);
    fresh.forEach(carry);
  }
  function sendHere(list: File[]) {
    if (!list.length) return;
    if (place !== "mega" || !shelf?.active) { toast(tx({ ru: "Свои файлы хранит Мегадиск. Откройте его и загрузите туда.", en: "Your own files live on the Megadisk. Open it and upload there.", kk: "Өз файлдарыңызды Мегадиск сақтайды." })); return; }
    const taken = new Set([...shelf.items.map((item) => item.name), ...sending.filter((one) => one.folder === folder).map((one) => one.name)]);
    send(list.map((file) => ({ file, folder, taken })));
  }
  async function sendFolder(list: File[]) {
    if (!list.length) return;
    if (list.length > 300) { toast.error(tx({ ru: "За один раз можно загрузить до 300 файлов", en: "Upload up to 300 files at a time", kk: "Бір ретте 300 файлға дейін" })); return; }
    const rooms = new Map<string, { id: string; taken: Set<string> }>();
    const ready: { file: File; folder: string | null; taken: Set<string> }[] = [];
    await change(async () => {
      for (const file of list) {
        let parent = { id: folder, taken: new Set<string>() } as { id: string | null; taken: Set<string> }, key = "";
        for (const part of file.webkitRelativePath.split("/").slice(0, -1).slice(0, 10)) {
          key += `${part}/`;
          let room = rooms.get(key);
          if (!room) {
            const name = entryName(part);
            const inside = await shelfOf("mega", parent.id);
            let made = inside.items.find((item) => item.folder && item.name === name);
            if (!made) { await ask("mega-folder", { name, folder: parent.id }); made = (await shelfOf("mega", parent.id)).items.find((item) => item.folder && item.name === name); }
            if (!made) throw new Error("Папка не создалась");
            room = { id: made.id, taken: new Set((await shelfOf("mega", made.id)).items.map((item) => item.name)) };
            rooms.set(key, room);
          }
          parent = room;
        }
        ready.push({ file, folder: parent.id, taken: parent.taken });
      }
    }, { ru: "Папка не загрузилась", en: "The folder was not uploaded", kk: "Қалта жүктелмеді" });
    send(ready);
  }

  // ---------- opening ----------
  async function siteFiles(where: StoragePlace, from: string | null, signal: AbortSignal): Promise<SiteSource[]> {
    const all: SiteSource[] = [];
    const visit = async (id: string | null, prefix: string, depth: number) => {
      signal.throwIfAborted();
      if (depth > 6) return;
      for (const item of (await shelfOf(where, id)).items) {
        if (item.folder) { if (where === "mega") await visit(item.id, `${prefix}${item.name}/`, depth + 1); }
        else if (isSiteAsset(item.name)) all.push({ path: prefix + item.name, url: urlOf(where, item), mime: item.mime, bytes: item.size, read: async () => Uint8Array.from(atob((await readSiteAsset({ data: { storage: where, id: item.id } })).data), (char) => char.charCodeAt(0)) });
        if (all.length > 300) throw new Error("В папке слишком много файлов для просмотра");
      }
    };
    await visit(from, "", 0);
    return all;
  }
  /** In the Android app a site opens in its own viewer, elsewhere over the page. */
  function showSite(next: { place: StoragePlace; folder: string | null; entry?: string; name: string }) {
    if (!appHas("viewSite")) { setSite(next); return; }
    void siteFiles(next.place, next.folder, AbortSignal.timeout(30_000)).then((all) => { if (!nativeSite(next.name, next.entry, all)) setSite(next); }, () => setSite(next));
  }
  const shown = useMemo(() => {
    const base = found ?? shelf?.items ?? [];
    return found ? base : arrange(filter === "sent" ? base.filter((item) => item.folder || item.sent) : filter === "made" ? base.filter((item) => item.folder || !item.sent) : base, order, filter === "sent" || filter === "made" ? "all" : filter);
  }, [found, shelf, order, filter]);
  const seen = useRef(shown);
  seen.current = shown;
  const open = useCallback((item: StorageItem) => {
    const where = placeOf(item, now.current.place);
    if (item.folder || (item.place && item.folder)) {
      setQuery(""); setFound(null); setPlace(where); setChosen(new Set()); setFilter("all");
      setWays((old) => ({ ...old, [where]: item.place ? [...(item.parent ? [{ id: item.parent, name: item.parentName ?? "" }] : []), { id: item.id, name: item.name }] : [...old[where], { id: item.id, name: item.name }] }));
      return;
    }
    if (songOf(item)) {
      const songs = seen.current.filter(songOf);
      openAlbum(songs.map((song) => ({ src: urlOf(placeOf(song, where), song), name: song.name, bytes: song.size })), Math.max(0, songs.findIndex((song) => song.id === item.id)));
      return;
    }
    if (!nativeView(item.name, urlOf(where, item))) setView({ place: where, item });
  }, []);
  const pick = useCallback((item: StorageItem) => setChosen((old) => { const next = new Set(old); if (!next.delete(item.id)) next.add(item.id); return next; }), []);
  const more = useCallback((item: StorageItem) => setOver({ kind: "item", item }), []);
  const close = useCallback(() => setOver(null), []);

  async function saveEdit(where: StoragePlace, item: StorageItem, name: string, audio: AudioPatch | null) {
    const src = where === "mega" ? megaFileUrl(item.id, "view") : `/api/disk/${item.id}`;
    const fresh = () => { bumpFileStamp(item.id); dropTags(src); forgetTrack(item.id); setRev((value) => value + 1); };
    if (name !== item.name) await ask(`${where}-rename`, { id: item.id, name });
    if (audio?.header || audio?.full) {
      if (where === "disk") {
        if (!audio.full) throw new Error("Теги не записались");
        const body = new FormData();
        body.set("op", "replace"); body.set("id", item.id);
        body.set("file", new File([new Uint8Array(audio.full)], name, { type: item.mime || "audio/mpeg" }));
        const res = await fetch("/api/disk", { method: "POST", credentials: "same-origin", body });
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message || "Теги не записались");
      } else {
        let done = false;
        if (audio.header) try { await stampMegaFile(item.id, audio.header); done = await confirmMegaStamp(item.id, audio.header); } catch (error) { if (!audio.full) throw error; }
        if (!done) {
          if (!audio.full) throw new Error("Теги не записались");
          // The new copy is complete before the old one goes away.
          const draft = siblingName(name, new Set([name, ...(shelf?.items ?? []).map((row) => row.name)]));
          const id = await uploadMegaFile(new File([new Uint8Array(audio.full)], draft, { type: item.mime || "audio/mpeg" }), item.parent ?? folder);
          await ask("mega-delete", { ids: [item.id] });
          await ask("mega-rename", { id, name });
        }
      }
      fresh();
    }
    await load();
  }

  const mega = place === "mega";
  const picked = shown.filter((item) => chosen.has(item.id));
  const title = way.at(-1)?.name || tx({ ru: "Хранилище", en: "Storage", kk: "Қойма" });
  const kinds = new Set((shelf?.items ?? []).map(sortOf));
  const filters: [typeof filter, string][] = [["all", tx({ ru: "Все", en: "All", kk: "Бәрі" })],
    ...(!mega && shelf?.items.some((item) => item.sent) ? [["sent", tx({ ru: "Прислал я", en: "Sent by me", kk: "Мен жібердім" })], ["made", tx({ ru: "Сделал ИИ", en: "Made by AI", kk: "ЖИ жасады" })]] as [typeof filter, string][] : []),
    ...([["picture", tx({ ru: "Фото", en: "Photos", kk: "Фото" })], ["video", tx({ ru: "Видео", en: "Videos", kk: "Бейне" })], ["sound", tx({ ru: "Музыка", en: "Music", kk: "Музыка" })], ["archive", tx({ ru: "Архивы", en: "Archives", kk: "Мұрағаттар" })], ["paper", tx({ ru: "Документы", en: "Documents", kk: "Құжаттар" })]] as [typeof filter, string][]).filter(([id]) => kinds.has(id as StorageSort))];
  const packName = (items: StorageItem[]) => (items.length === 1 ? items[0]!.name.replace(/\.[^.]{1,5}$/, "") : way.at(-1)?.name || tx({ ru: "Архив", en: "Archive", kk: "Мұрағат" }));
  const drop = (items: StorageItem[]) => { const where = placeOf(items[0]!, place), ids = items.map((item) => item.id); close(); setChosen(new Set());
    void change(async () => { await ask(`${where}-delete`, { ids }); ids.forEach(forgetTrack); }, { ru: "Не удалось удалить", en: "Could not delete", kk: "Жою мүмкін болмады" }); };
  const buy = () => { close(); const once = crypto.randomUUID(); void change(() => ask(`${place}-buy`, { once }), { ru: "Не купилось", en: "Purchase failed", kk: "Сатып алынбады" }).then((ok) => { if (ok) toast.success(tx({ ru: "Готово", en: "Done", kk: "Дайын" })); }); };

  return (
    <div className="sd" data-place={place} data-vv-upload="" data-drag={over2 || undefined}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDrag(true); } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(event) => { event.preventDefault(); setDrag(false); sendHere([...event.dataTransfer.files]); }}>
      {way.map((step, index) => <BackStep key={step.id} onBack={() => climb(index)} />)}
      <header className="sd-head">
        {way.length ? <><button type="button" className="press sd-round" aria-label={tx({ ru: "На уровень выше", en: "Up one level", kk: "Бір деңгей жоғары" })} onClick={() => climb(way.length - 1)}><ChevronLeft /></button><h2>{title}</h2></>
          : <div className="sd-lanes" role="tablist" data-at={place}>
            {(["disk", "mega"] as const).map((id) => <button key={id} type="button" role="tab" aria-selected={place === id} onClick={() => turn(id)}>{id === "disk" ? tx({ ru: "Диск ИИ", en: "AI Disk", kk: "ЖИ дискісі" }) : tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })}</button>)}
          </div>}
        <button type="button" className="press sd-round" aria-label={tx({ ru: "Порядок и вид", en: "Order and view", kk: "Рет және көрініс" })} onClick={() => setOver({ kind: "look" })}><ArrowDownUp /></button>
        <button type="button" className="press sd-round sd-plus" aria-label={tx({ ru: "Добавить", en: "Add", kk: "Қосу" })} onClick={() => setOver({ kind: "add" })}><Plus /></button>
      </header>
      <label className="sd-search"><Search aria-hidden /><input type="search" value={query} maxLength={80} placeholder={tx({ ru: "Найти на обоих дисках", en: "Search both disks", kk: "Екі дискіден іздеу" })} onChange={(event) => setQuery(event.target.value)} />
        {query ? <button type="button" aria-label={tx({ ru: "Очистить", en: "Clear", kk: "Тазалау" })} onClick={() => setQuery("")}><X /></button> : null}</label>
      <div className="sd-body">
        {problem && !shelf ? <SectionUnavailable retry={() => { setProblem(null); void load(); }} /> : !shelf && !found ? <PageLoader /> : <>
          {!found && shelf ? way.length === 0 ? <Space shelf={shelf} onBuy={() => (mega && !shelf.verified ? void load() : setOver({ kind: "buy" }))} onShare={() => setOver({ kind: "share", item: null })} /> : (
            <nav className="sd-crumbs" aria-label={tx({ ru: "Путь", en: "Path", kk: "Жол" })}>
              <button type="button" className="press" onClick={() => climb(0)}>{mega ? tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" }) : tx({ ru: "Диск ИИ", en: "AI Disk", kk: "ЖИ дискісі" })}</button>
              {way.map((step, index) => <span key={step.id}><ChevronRight aria-hidden /><button type="button" className="press" aria-current={index === way.length - 1 ? "page" : undefined} onClick={() => climb(index + 1)}>{step.name}</button></span>)}
            </nav>
          ) : null}
          {job ? <div className="sd-job" role="status">
            {job.state === "failed" ? <X className="text-danger" /> : <ProgressRing ratio={job.state === "done" ? 1 : job.total ? job.done / job.total : 0} label={job.name} />}
            <span><b>{job.kind === "pack" ? tx({ ru: "Собираем архив", en: "Packing", kk: "Мұрағат жиналуда" }) : job.kind === "unpack" ? tx({ ru: "Распаковываем", en: "Unpacking", kk: "Ашылуда" }) : tx({ ru: "Копируем на Мегадиск", en: "Copying to the Megadisk", kk: "Мегадискіге көшірілуде" })}</b>
              <small>{job.state === "failed" ? job.error : `${sizeLabel(job.done, lang)} / ${sizeLabel(job.total, lang)}`}</small></span>
            <button type="button" className="press sd-round" aria-label={job.state === "work" ? tx({ ru: "Остановить", en: "Stop", kk: "Тоқтату" }) : tx({ ru: "Убрать", en: "Dismiss", kk: "Алып тастау" })} onClick={() => { if (job.state === "work") void ask("job-stop", { id: job.id }).catch(() => undefined); else setJob(null); }}><X /></button>
          </div> : null}
          {mega && sending.length ? <ul className="sd-sending">{sending.slice(0, 8).map((one) => <li key={one.id}>
            {one.problem ? <button type="button" className="press sd-round" aria-label={tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })} onClick={() => { const next = { ...one, problem: undefined, ratio: 0, stop: new AbortController() }; note(one.id, next); carry(next); }}><CloudUpload /></button> : <ProgressRing ratio={one.ratio} label={one.name} />}
            <span><b>{one.name}</b><small data-bad={one.problem ? true : undefined}>{one.problem ?? [`${sizeLabel(one.file.size * one.ratio, lang)} / ${sizeLabel(one.file.size, lang)}`, one.tick ? pace(one.tick) : ""].filter(Boolean).join(", ")}</small></span>
            <button type="button" className="press sd-round" aria-label={`${tx({ ru: "Отменить загрузку", en: "Cancel the upload", kk: "Жүктеуді тоқтату" })}: ${one.name}`} onClick={() => { one.stop.abort(); setSending((all) => all.filter((row) => row.id !== one.id)); }}><X /></button>
          </li>)}{sending.length > 8 ? <li><small>{tx({ ru: `И ещё ${sending.length - 8}`, en: `And ${sending.length - 8} more`, kk: `Тағы ${sending.length - 8}` })}</small></li> : null}</ul> : null}
          {mega && shelf?.active && !found ? <MegaUrlImport folder={folder} ready={shelf.ready !== false} onDone={() => void load()} /> : null}
          {!found && filters.length > 2 && (shelf?.items.length ?? 0) > 3 ? <div className="sd-filters">{filters.map(([id, name]) => <button key={id} type="button" className="press" aria-pressed={filter === id} onClick={() => setFilter(id)}>{name}</button>)}</div> : null}
          {shown.length ? <ul className="sd-items" data-tiles={tiles && !found ? true : undefined}>{shown.map((item) => <Entry key={`${item.id}:${rev}`} place={placeOf(item, place)} item={item} tile={tiles && !found} on={chosen.has(item.id)} picking={chosen.size > 0 && !found} onOpen={open} onPick={pick} onMore={more} />)}</ul>
            : found ? <div className="sd-empty"><Search /><strong>{tx({ ru: "Ничего не нашлось", en: "Nothing found", kk: "Ештеңе табылмады" })}</strong><p>{tx({ ru: "Попробуйте другую часть имени.", en: "Try another part of the name.", kk: "Атаудың басқа бөлігін байқаңыз." })}</p></div>
            : !mega || shelf?.active ? <div className="sd-empty"><FolderOpen /><strong>{filter !== "all" ? tx({ ru: "Таких файлов здесь нет", en: "No files of this kind", kk: "Мұндай файл жоқ" }) : tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Әзірге бос" })}</strong>
              <p>{mega ? tx({ ru: "Перетащите файлы сюда или нажмите на плюс.", en: "Drop files here or press the plus.", kk: "Файлдарды осында сүйреңіз немесе плюсті басыңыз." }) : tx({ ru: "Попросите ИИ нарисовать картинку или собрать документ: результат появится здесь.", en: "Ask the AI for a picture or a document: the result will appear here.", kk: "ЖИ-ден сурет немесе құжат сұраңыз: нәтиже осында шығады." })}</p>
              {mega && filter === "all" ? <button type="button" className="press wp-button wp-primary" onClick={() => files.current?.click()}><FileUp />{tx({ ru: "Загрузить файлы", en: "Upload files", kk: "Файл жүктеу" })}</button> : null}</div> : null}
        </>}
      </div>
      {picked.length && !found ? <div className="sd-bar" role="toolbar" aria-label={tx({ ru: "Выбранные файлы", en: "Selected files", kk: "Таңдалған файлдар" })}>
        <button type="button" className="press sd-round" aria-label={tx({ ru: "Снять выбор", en: "Clear", kk: "Таңдауды алу" })} onClick={() => setChosen(new Set())}><X /></button>
        <b>{picked.length}</b>
        <button type="button" className="press sd-all" onClick={() => setChosen(picked.length === shown.length ? new Set() : new Set(shown.map((item) => item.id)))}>{tx({ ru: "Все", en: "All", kk: "Бәрі" })}</button>
        <span />
        <button type="button" className="press sd-round" aria-label={tx({ ru: "В архив", en: "Pack", kk: "Мұрағатқа" })} onClick={() => setOver({ kind: "pack", items: picked })}><Archive /></button>
        {mega || !picked.some((item) => item.folder) ? <button type="button" className="press sd-round" aria-label={tx({ ru: "Переместить", en: "Move", kk: "Жылжыту" })} onClick={() => setOver({ kind: "move", items: picked })}><FolderInput /></button> : null}
        {!mega ? <button type="button" className="press sd-round" aria-label={tx({ ru: "Скопировать на Мегадиск", en: "Copy to the Megadisk", kk: "Мегадискіге көшіру" })} onClick={() => start("disk-to-mega", { ids: picked.map((item) => item.id) })}><CloudUpload /></button> : null}
        <button type="button" className="press sd-round text-danger" aria-label={tx({ ru: "Удалить", en: "Delete", kk: "Жою" })} onClick={() => setOver({ kind: "drop", items: picked })}><Trash2 /></button>
      </div> : null}
      <input ref={files} type="file" multiple hidden onChange={(event) => { const list = [...event.target.files ?? []]; event.target.value = ""; sendHere(list); }} />
      <input ref={folderInput} type="file" multiple hidden {...{ webkitdirectory: "", directory: "" }} onChange={(event) => { const list = [...event.target.files ?? []]; event.target.value = ""; void sendFolder(list); }} />

      {over?.kind === "add" ? <Sheet title={tx({ ru: "Добавить", en: "Add", kk: "Қосу" })} onClose={close}>
        {mega && !shelf?.active ? <p className="sd-note">{tx({ ru: "Мегадиск откроется после подключения.", en: "The Megadisk opens after you connect it.", kk: "Мегадиск қосылғаннан кейін ашылады." })}</p> : <>
          {mega ? <>
            <Row icon={<FileUp />} label={tx({ ru: "Файлы", en: "Files", kk: "Файлдар" })} note={tx({ ru: "Любые, до 2 ГБ", en: "Any, up to 2 GB", kk: "Кез келген, 2 ГБ-қа дейін" })} onClick={() => { close(); files.current?.click(); }} />
            <Row icon={<FolderUp />} label={tx({ ru: "Папку целиком", en: "A whole folder", kk: "Тұтас қалта" })} onClick={() => { close(); folderInput.current?.click(); }} />
          </> : <Row icon={<CloudUpload />} label={tx({ ru: "Загрузить свои файлы", en: "Upload my files", kk: "Өз файлдарымды жүктеу" })} note={tx({ ru: "Их хранит Мегадиск", en: "They live on the Megadisk", kk: "Оларды Мегадиск сақтайды" })} onClick={() => { close(); turn("mega"); }} />}
          {mega || !way.length ? <Row icon={<FolderPlus />} label={tx({ ru: "Новая папка", en: "New folder", kk: "Жаңа қалта" })} onClick={() => setOver({ kind: "folder" })} /> : null}
          {shelf?.items.length ? <Row icon={<Archive />} label={tx({ ru: "Собрать архив из всего здесь", en: "Pack everything here", kk: "Мұндағының бәрін мұрағаттау" })} onClick={() => setOver({ kind: "pack", items: shelf.items })} /> : null}
        </>}
      </Sheet> : null}
      {over?.kind === "folder" ? <Sheet title={tx({ ru: "Новая папка", en: "New folder", kk: "Жаңа қалта" })} onClose={close}><NameForm first="" button={tx({ ru: "Создать", en: "Create", kk: "Құру" })} onDone={(name) => { close(); void change(() => ask(`${place}-folder`, { name, folder }), { ru: "Папка не создалась", en: "Could not create the folder", kk: "Қалта жасалмады" }); }} /></Sheet> : null}
      {over?.kind === "name" ? <Sheet title={tx({ ru: "Переименовать", en: "Rename", kk: "Атын өзгерту" })} onClose={close}><NameForm first={over.item.name} button={tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })} onDone={(name) => { const { item } = over; close(); void change(() => ask(`${placeOf(item, place)}-rename`, { id: item.id, name, isFolder: item.folder }), { ru: "Имя не сменилось", en: "Could not rename", kk: "Атауы өзгермеді" }); }} /></Sheet> : null}
      {over?.kind === "pack" ? <Sheet title={tx({ ru: "Собрать архив", en: "Pack an archive", kk: "Мұрағат жинау" })} onClose={close}>
        <p className="sd-note">{tx({ ru: `Получится ZIP, он появится в этой папке. Выбрано: ${over.items.length}.`, en: `A ZIP file will appear in this folder. Selected: ${over.items.length}.`, kk: `ZIP осы қалтада пайда болады. Таңдалды: ${over.items.length}.` })}</p>
        <NameForm key="pack" first="" button={tx({ ru: "Собрать", en: "Pack", kk: "Жинау" })} onDone={(name) => { const { items } = over; close(); start(`${placeOf(items[0]!, place)}-pack`, { ids: items.map((item) => item.id), name, folder }); }} />
        <Row icon={<Archive />} label={`${packName(over.items)}.zip`} note={tx({ ru: "Назвать так", en: "Use this name", kk: "Осылай атау" })} onClick={() => { const { items } = over; close(); start(`${placeOf(items[0]!, place)}-pack`, { ids: items.map((item) => item.id), name: packName(items), folder }); }} />
      </Sheet> : null}
      {over?.kind === "move" ? <Sheet title={tx({ ru: "Куда переместить", en: "Move to", kk: "Қайда жылжыту" })} onClose={close}><MoveList place={placeOf(over.items[0]!, place)} items={over.items} here={over.items[0]!.place ? over.items[0]!.parent ?? null : folder} onDone={(to) => { const { items } = over; close(); setChosen(new Set()); void change(() => ask(`${placeOf(items[0]!, place)}-move`, { ids: items.map((item) => item.id), folder: to }), { ru: "Не удалось переместить", en: "Could not move", kk: "Жылжытылмады" }); }} /></Sheet> : null}
      {over?.kind === "drop" ? <Sheet title={over.items.length === 1 ? tx({ ru: `Удалить «${over.items[0]!.name}»?`, en: `Delete “${over.items[0]!.name}”?`, kk: `«${over.items[0]!.name}» жою керек пе?` }) : tx({ ru: `Удалить выбранное: ${over.items.length}?`, en: `Delete ${over.items.length} items?`, kk: `Таңдалғанды жою керек пе: ${over.items.length}?` })} onClose={close}>
        <p className="sd-note">{over.items.some((item) => item.folder) ? placeOf(over.items[0]!, place) === "mega" ? tx({ ru: "Папки удалятся вместе со всем, что внутри. Вернуть файлы нельзя.", en: "Folders go with everything inside. This cannot be undone.", kk: "Қалталар ішіндегілерімен бірге жойылады. Қайтару мүмкін емес." }) : tx({ ru: "Файлы из папок останутся на Диске.", en: "Files of the folders stay on the Disk.", kk: "Қалталардағы файлдар Дискіде қалады." }) : tx({ ru: "Вернуть их не получится, ссылки перестанут работать.", en: "This cannot be undone, and the links stop working.", kk: "Қайтару мүмкін емес, сілтемелер жұмысын тоқтатады." })}</p>
        <div className="sd-two"><button type="button" className="press wp-button" onClick={close}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button><button type="button" className="press wp-button sd-danger" onClick={() => drop(over.items)}>{tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</button></div>
      </Sheet> : null}
      {over?.kind === "buy" && shelf ? <Sheet title={mega ? tx({ ru: `Мегадиск на ${shelf.days} дней`, en: `Megadisk for ${shelf.days} days`, kk: `Мегадиск ${shelf.days} күнге` }) : tx({ ru: `Ещё ${sizeLabel(shelf.step ?? 0, lang)} на Диске`, en: `${sizeLabel(shelf.step ?? 0, lang)} more on the Disk`, kk: `Дискіге тағы ${sizeLabel(shelf.step ?? 0, lang)}` })} onClose={close}>
        <p className="sd-note">{mega ? tx({ ru: "Срок прибавится к уже оплаченному.", en: "The time is added to what is already paid.", kk: "Мерзім төленген уақытқа қосылады." }) : tx({ ru: "Место добавляется навсегда.", en: "The space is added for good.", kk: "Орын біржола қосылады." })}</p>
        <button type="button" className="press wp-button wp-primary sd-wide" disabled={busy} onClick={buy}><VubleIcon />{tx({ ru: `Оплатить ${shelf.price} вублей`, en: `Pay ${shelf.price} vubles`, kk: `${shelf.price} вубль төлеу` })}</button>
      </Sheet> : null}
      {over?.kind === "look" ? <Sheet title={tx({ ru: "Порядок и вид", en: "Order and view", kk: "Рет және көрініс" })} onClose={close}>
        <div className="sd-two">{([[false, <List key="l" />, tx({ ru: "Списком", en: "List", kk: "Тізім" })], [true, <LayoutGrid key="g" />, tx({ ru: "Плиткой", en: "Tiles", kk: "Плитка" })]] as const).map(([on, icon, name]) => <button key={name} type="button" className="press wp-button" data-on={tiles === on || undefined} aria-pressed={tiles === on} onClick={() => { setTiles(on); keep("tiles", on ? "1" : "0"); }}>{icon}{name}</button>)}</div>
        {([["new", tx({ ru: "Сначала новые", en: "Newest first", kk: "Алдымен жаңалары" })], ["name", tx({ ru: "По имени", en: "By name", kk: "Атауы бойынша" })], ["size", tx({ ru: "Сначала большие", en: "Largest first", kk: "Алдымен үлкендері" })], ["kind", tx({ ru: "По типу", en: "By type", kk: "Түрі бойынша" })]] as [StorageOrder, string][]).map(([id, name]) => <Row key={id} icon={order === id ? <Check /> : <span className="size-5" />} label={name} onClick={() => { setOrder(id); keep("order", id); }} />)}
      </Sheet> : null}
      {over?.kind === "item" ? (() => {
        const { item } = over, where = placeOf(item, place), archive = /\.zip$/i.test(item.name), folderOf = item.place ? item.parent ?? null : folder;
        return <Sheet title={item.name} onClose={close}>
          <Row icon={songOf(item) ? <Play /> : <FolderOpen />} label={songOf(item) ? tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" }) : tx({ ru: "Открыть", en: "Open", kk: "Ашу" })} onClick={() => { close(); open(item); }} />
          {songOf(item) ? musicActions({ src: urlOf(where, item), name: item.name, bytes: item.size }, tx).map((action) => <Row key={action.label} icon={action.icon} label={action.label} onClick={() => { close(); action.onClick(); }} />) : null}
          {archive ? <Row icon={<PackageOpen />} label={tx({ ru: "Распаковать", en: "Unpack", kk: "Мұрағатты ашу" })} note={tx({ ru: "В новую папку рядом", en: "Into a new folder beside it", kk: "Қасындағы жаңа қалтаға" })} onClick={() => { close(); start(`${where}-unpack`, { id: item.id, folder: folderOf }); }} /> : <Row icon={<Archive />} label={tx({ ru: "Собрать в архив", en: "Pack into an archive", kk: "Мұрағатқа жинау" })} onClick={() => setOver({ kind: "pack", items: [item] })} />}
          {item.folder || isPage(item.name) ? <Row icon={<Monitor />} label={tx({ ru: "Открыть как сайт", en: "Open as a website", kk: "Сайт ретінде ашу" })} onClick={() => { close(); showSite({ place: where, folder: item.folder ? item.id : folderOf, entry: item.folder ? undefined : item.name, name: item.name }); }} /> : null}
          {!item.folder && documentKind(item.name) ? <Row icon={<Pencil />} label={tx({ ru: "Редактировать текст", en: "Edit the text", kk: "Мәтінді өңдеу" })} onClick={() => { close(); setEdit({ place: where, item, as: "text" }); }} /> : null}
          {songOf(item) ? <Row icon={<Pencil />} label={tx({ ru: "Название, автор и обложка", en: "Title, artist and cover", kk: "Атауы, авторы, мұқабасы" })} onClick={() => { close(); setEdit({ place: where, item, as: "tags" }); }} /> : null}
          {item.folder ? null : <Row icon={<Download />} label={tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })} onClick={() => { close(); save(where, item); }} />}
          {where === "disk" ? <Row icon={<CloudUpload />} label={tx({ ru: "Скопировать на Мегадиск", en: "Copy to the Megadisk", kk: "Мегадискіге көшіру" })} onClick={() => { close(); start("disk-to-mega", { ids: [item.id] }); }} /> : <Row icon={<Link2 />} label={tx({ ru: "Доступ по ссылке", en: "Access by a link", kk: "Сілтеме арқылы қолжетім" })} note={item.link ? tx({ ru: "Открыт", en: "Open", kk: "Ашық" }) : undefined} onClick={() => setOver({ kind: "share", item })} />}
          <Row icon={<Pencil />} label={tx({ ru: "Переименовать", en: "Rename", kk: "Атын өзгерту" })} onClick={() => setOver({ kind: "name", item })} />
          {where === "mega" || !item.folder ? <Row icon={<FolderInput />} label={tx({ ru: "Переместить", en: "Move", kk: "Жылжыту" })} onClick={() => setOver({ kind: "move", items: [item] })} /> : null}
          <Row icon={<Trash2 />} danger label={tx({ ru: "Удалить", en: "Delete", kk: "Жою" })} onClick={() => setOver({ kind: "drop", items: [item] })} />
        </Sheet>;
      })() : null}
      {over?.kind === "share" ? (() => {
        const { item } = over, open = item ? item.link : shelves["disk/"]?.share, token = (url: string) => ({ token: url.slice(url.lastIndexOf("/") + 1) });
        return <ShareBox name={item?.name ?? tx({ ru: "Весь Диск", en: "Whole Disk", kk: "Бүкіл Диск" })} peek={async () => (open ? token(open).token : null)} onClose={() => { close(); void load(); }}
          create={async () => token((await ask<{ url: string }>(item ? "mega-share" : "disk-share", item ? { id: item.id } : {})).url)} drop={() => ask(item ? "mega-unshare" : "disk-unshare", item ? { id: item.id } : {})}
          note={item ? undefined : tx({ ru: "Откроется всё, что сделал ИИ, в том числе позже. Файлы, которые прислали вы, не видны.", en: "This opens everything the AI made, also later on. Files you sent stay hidden.", kk: "ЖИ жасағанның бәрі, кейінгісі де ашылады. Сіз жіберген файлдар көрінбейді." })} />;
      })() : null}
      {view ? <Suspense fallback={null}><FilePreview file={{ src: urlOf(view.place, view.item), download: `/api/${view.place}/${view.item.id}?dl=1` }} label={view.item.name} onClose={() => setView(null)} /></Suspense> : null}
      {site ? <SitePreview name={site.name} entry={site.entry} onClose={() => setSite(null)} load={(signal) => siteFiles(site.place, site.folder, signal)} /> : null}
      {edit?.as === "text" ? <DocumentEditor storage={edit.place} file={edit.item} onClose={() => setEdit(null)} onSaved={async () => { bumpFileStamp(edit.item.id); await load(); }} /> : null}
      {edit?.as === "tags" ? <FileEditor file={{ id: edit.item.id, name: edit.item.name, bytes: edit.item.size, src: urlOf(edit.place, edit.item) }} music busy={busy} onClose={() => setEdit(null)} onSave={(name, audio) => saveEdit(edit.place, edit.item, name, audio)} /> : null}
    </div>
  );
}
