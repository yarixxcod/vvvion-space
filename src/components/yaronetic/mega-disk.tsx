import { FileTile } from "./file-tile";
import { PickMark } from "./pick-mark";
import { ShareBox } from "./share-box";
import { VoicePlayer } from "./voice-player";
import { VubleIcon } from "./vuble-coin";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { isNetworkError } from "@/lib/load-error";
import { readSiteAsset } from "@/lib/files/documents.fn";
import { isSiteAsset, documentKind } from "@/lib/files/document-kind";
import { Monitor } from "lucide-react";
import { DocumentEditor } from "./document-editor";
import { SitePreview, type SiteSource } from "./site-preview";
import { isPage, nativeSite, nativeView, viewable } from "@/lib/native-view";
import { appHas } from "@/lib/app-bridge";
import { ViewButton } from "./view-button";
import { DocPreview } from "@/components/yaronetic/doc-preview";
import { officeKind } from "@/lib/files/office-preview";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Folder, FolderPlus, Music2, Pencil, Share2, Trash2 } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { FileVideo } from "@/components/yaronetic/fit-video";
import { toast } from "sonner";
import { ArtistNames } from "@/components/yaronetic/artist-card";
import { FileBar } from "@/components/yaronetic/file-bar";
import { FileEditor, type AudioPatch } from "@/components/yaronetic/file-editor";
import { FileMenu, type FileAction } from "@/components/yaronetic/file-facts";
import { forgetTrack, openAlbum, useTrackInfo } from "@/components/yaronetic/music-dock";
import { MegaUrlImport } from "@/components/yaronetic/mega-url-import";
import { musicActions } from "@/components/yaronetic/music-actions";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { VerifyMailButton } from "@/components/yaronetic/verify-mail";
import { UploadMeter, sizeLabel, type UploadView } from "@/components/yaronetic/upload-meter";
import { compareFiles, matchQuery, type SortDir, type SortKey } from "@/lib/files/order";
import { readUiLang, txNow, useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { bumpFileStamp, dropTags, withStamp } from "@/lib/music/load";
import { isMusicFile, musicBits } from "@/lib/music/tags";
import { entryName, siblingName } from "@/lib/social/mega-plan";
import { buyMega, dropMegaShare, getMega, listMegaFolders, makeMegaFolder, moveMega, peekMegaLink, removeMega, renameMega, shareMega, type MegaEntry, type MegaView } from "@/lib/social/mega";
import { downloadMegaFile, finishMegaClient, MegaFinishError, megaAuthHeaders, megaFileUrl, confirmMegaStamp, stampMegaFile, uploadMegaFile } from "@/lib/social/mega-upload";
import { useCircleNest } from "@/lib/circle-history";

function untilLabel(value: string | null, locale: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { day: "numeric", month: "long" });
}

function mb(bytes: number, locale: string) {
  return (bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 });
}

function fileKind(entry: MegaEntry): "image" | "video" | "audio" | "pdf" | "text" | "file" {
  const mime = entry.mime.toLowerCase();
  const name = entry.name.toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|avif|heic|svg)$/.test(name)) return "image";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov|m4v)$/.test(name)) return "video";
  if (mime.startsWith("audio/") || /\.(mp3|ogg|wav|m4a|aac|flac)$/.test(name)) return "audio";
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("text/") || /\.(txt|md|json|csv|log|xml|yaml|yml)$/.test(name)) return "text";
  return "file";
}

const say = (err: unknown, fallback: { ru: string; en: string; kk: string }) =>
  localizeKnownUiError(err, readUiLang()) ?? (readUiLang() === "ru" && err instanceof Error && err.message ? err.message : txNow(fallback));

function draftName(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 8 ? name.slice(dot) : "";
  const stem = (ext ? name.slice(0, name.length - ext.length) : name).trim().slice(0, 48);
  const tail = Math.random().toString(36).slice(2, 6);
  return `${stem} ${tail}${ext}`.trim().slice(0, 80);
}

function asFile(bytes: Uint8Array, name: string, type: string): File {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new File([copy], name, { type });
}

function MegaPreview({
  entry,
  src,
  busy,
  onClose,
  onDownload,
}: {
  entry: MegaEntry;
  src: string;
  busy: boolean;
  onClose: () => void;
  onDownload: () => void;
}) {
  const tx = useTx();
  const kind = fileKind(entry);
  const [text, setText] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);

  useEffect(() => {
    if (kind !== "text" || entry.bytes > 200_000) return;
    let dead = false;
    void fetch(src, { credentials: "same-origin", headers: megaAuthHeaders() })
      .then(async (res) => {
        if (!res.ok) {
          const parsed = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(parsed.message || "Не открылось");
        }
        return res.text();
      })
      .then((value) => {
        if (!dead) setText(value);
      })
      .catch((err: unknown) => {
        if (!dead) setTextError(say(err, { ru: "Не открылось", en: "Could not open", kk: "Ашылмады" }));
      });
    return () => {
      dead = true;
    };
  }, [entry.bytes, kind, src]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label={entry.name}>
      <div className="flex items-center gap-2">
        <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} className="text-white" />
        <p className="min-w-0 flex-1 truncate text-sm text-white">{entry.name}</p>
        <button type="button" className="press inline-flex h-11 items-center gap-1.5 rounded-2xl bg-elev px-3 text-sm disabled:opacity-40" disabled={busy} onClick={onDownload}>
          <Download className="size-4" />
          {tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}
        </button>
        <button type="button" className="press hidden h-11 rounded-2xl border border-line bg-elev px-3 text-sm md:inline-flex" onClick={onClose}>
          {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
        </button>
      </div>
      <div className="mt-3 flex min-h-0 flex-1 items-center justify-center overflow-auto">
        {kind === "image" ? <img src={src} alt={entry.name} className="max-h-full max-w-full object-contain" /> : null}
        {kind === "video" ? <FileVideo src={src} name={entry.name} stage /> : null}
        {kind === "audio" && !isMusicFile(entry.name, entry.mime) ? <div className="w-full max-w-sm"><VoicePlayer src={src} name={entry.name} bytes={entry.bytes} download={false} title={entry.name} /></div> : null}
        {kind === "audio" && isMusicFile(entry.name, entry.mime) ? (
          <button type="button" className="press rounded-3xl bg-white px-5 py-3 text-sm font-medium text-black" onClick={() => openAlbum([{ src, name: entry.name, bytes: entry.bytes }])}>
            {tx({ ru: "Слушать", en: "Listen", kk: "Тыңдау" })}
          </button>
        ) : null}
        {kind === "pdf" || (kind === "file" && officeKind(entry.name)) ? (
          <DocPreview name={entry.name} src={src} headers={megaAuthHeaders()} className="min-h-0 flex-1" />
        ) : null}
        {kind === "text" ? (
          entry.bytes > 200_000 ? (
            <p className="text-sm text-white">{tx({ ru: "Слишком большой для просмотра. Его можно скачать.", en: "Too large to preview. You can download it.", kk: "Алдын ала қарауға тым үлкен. Жүктеп алуға болады." })}</p>
          ) : textError ? (
            <p className="text-sm text-white">{textError}</p>
          ) : text == null ? (
            <PageLoader compact />
          ) : (
            <pre className="max-h-full w-full overflow-auto rounded-2xl bg-elev p-4 text-left text-xs whitespace-pre-wrap">{text}</pre>
          )
        ) : null}
        {kind === "file" && !officeKind(entry.name) ? <p className="px-6 text-center text-sm text-white">{tx({ ru: "Для этого файла нет просмотра. Его можно скачать.", en: "No preview for this file. You can download it.", kk: "Бұл файлды алдын ала қарау мүмкін емес. Жүктеп алуға болады." })}</p> : null}
      </div>
    </div>
  );
}

function TrackRow({
  src,
  name,
  bytes,
  disabled,
  picked,
  menu,
  onPlay,
  onPick,
}: {
  src: string;
  name: string;
  bytes: number;
  disabled: boolean;
  picked: boolean;
  menu: ReactNode;
  onPlay: () => void;
  onPick: () => void;
}) {
  const tx = useTx();
  const { row, info: tags } = useTrackInfo(src, name);
  const cover = tags?.cover ?? null;
  const title = tags?.title || name.replace(/\.[^.]+$/, "");
  const bits = musicBits(tags, bytes);
  const extra = bits || sizeLabel(bytes);

  return (
    <li ref={(node) => { row.current = node; }} className="relative z-0 flex items-center gap-2 rounded-2xl border border-line bg-bg px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="relative shrink-0">
          <button type="button" className="press block" onClick={onPlay} disabled={disabled}>
            {cover ? <img src={cover} alt="" className="size-14 rounded-xl object-cover" /> : (
              <span className="grid size-14 place-items-center rounded-xl bg-subtle">
                <Music2 className="size-4 text-muted" />
              </span>
            )}
          </button>
          <button
            type="button"
            aria-pressed={picked}
            aria-label={picked ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алып тастау" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })}
            className={`absolute -top-1.5 -left-1.5 z-10 grid size-6 before:absolute before:-inset-2.5 before:content-[''] place-items-center rounded-full border text-[11px] leading-none ${picked ? "border-accent bg-accent text-accent-fg" : "border-line bg-bg text-transparent"}`}
            onClick={onPick}
          >
            ✓
          </button>
        </span>
        <span className="min-w-0 flex-1">
          <button type="button" className="press block w-full truncate text-left text-[0.95rem] leading-snug" onClick={onPlay} disabled={disabled}>{title}</button>
          {tags?.artist ? (
            <span className="mt-0.5 block overflow-x-auto whitespace-nowrap text-[0.8125rem] leading-snug text-faint [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <ArtistNames name={tags.artist} className="text-faint" />
            </span>
          ) : null}
          {extra ? <span className="mt-1 block truncate text-xs leading-none tabular-nums whitespace-nowrap text-faint">{extra}</span> : null}
        </span>
      </div>
      {menu}
    </li>
  );
}

/** Folders and music keep their rows; every other file is a square. */
const isSquare = (entry: MegaEntry) => entry.kind === "file" && !isMusicFile(entry.name, entry.mime);

/** The system Back button leaves one folder at a time. */
function BackStep({ onBack }: { onBack: () => void }) {
  useCircleNest(true, onBack);
  return null;
}

export function MegaDisk() {
  const tx = useTx();
  const locale = uiLocale(useLang());
  const [view, setView] = useState<MegaView | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [meter, setMeter] = useState<UploadView | null>(null);
  const [meterKind, setMeterKind] = useState<"up" | "down" | null>(null);
  const [open, setOpen] = useState<MegaEntry | null>(null);
  const [edit, setEdit] = useState<MegaEntry | null>(null);
  const [document, setDocument] = useState<MegaEntry | null>(null);
  const [site, setSite] = useState<{folder:string|null;entry?:string;name:string}|null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("date");
  const [dir, setDir] = useState<SortDir>("desc");
  const [query, setQuery] = useState("");
  const [rev, setRev] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [dests, setDests] = useState<{ id: string; name: string }[] | null>(null);
  const [share, setShare] = useState<{ id: string; name: string } | null>(null);
  const [held, setHeld] = useState<{ id: string; swap?: { oldId: string; name: string } } | null>(null);
  const [dup, setDup] = useState<{ file: File; existingId: string; name: string; rest: File[] } | null>(null);
  const [removing, setRemoving] = useState("");
  const folderRef = useRef<string | null>(null);
  useCircleNest(Boolean(open), () => setOpen(null));
  useCircleNest(Boolean(edit), () => setEdit(null));
  const nested = Boolean(folder || open || edit);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: nested }));
    return () => { window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false })); };
  }, [nested]);
  const abortRef = useRef<AbortController | null>(null);

  function href(id: string) {
    void rev;
    return withStamp(megaFileUrl(id, "view"), id);
  }

  function load(next = folderRef.current) {
    return getMega({ data: { folder: next } }).then((row) => {
      // A slow answer must not replace the folder opened after it.
      if (next === folderRef.current) setView(row);
      setError(null);
      return row;
    });
  }

  function toggle(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function openMove() {
    try {
      setDests(await listMegaFolders());
    } catch (err) {
      toast.error(say(err, { ru: "Папки не открылись", en: "Could not load folders", kk: "Қалталар ашылмады" }));
    }
  }

  async function sendMove(dest: string | null) {
    if (!picked.length || busy) return;
    setBusy(true);
    try {
      setView(await moveMega({ data: { ids: picked, folder, dest } }));
      setPicked([]);
      setDests(null);
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Не удалось переместить", en: "Could not move the files", kk: "Файлдарды жылжыту мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let dead = false;
    void getMega({ data: { folder: null } })
      .then((row) => {
        if (!dead) setView(row);
      })
      .catch((err: unknown) => {
        if (!dead) setError(say(err, { ru: "Мегадиск не открылся", en: "Could not open Megadisk", kk: "Мегадиск ашылмады" }));
      });
    return () => {
      dead = true;
    };
  }, []);

  async function buy() {
    if (busy || !view) return;
    if (!view.verified) {
      toast(tx({ ru: "Сначала подтвердите почту", en: "Verify your email first", kk: "Алдымен поштаны растаңыз" }));
      return;
    }
    setBusy(true);
    try {
      await buyMega();
      await load(null);
      toast(tx({ ru: "Мегадиск открыт", en: "Megadisk is open", kk: "Мегадиск ашылды" }));
    } catch (err) {
      toast.error(say(err, { ru: "Не купилось", en: "Purchase failed", kk: "Сатып алу мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function openFolder(next: string | null) {
    const before = folderRef.current;
    folderRef.current = next;
    try {
      const row = await getMega({ data: { folder: next } });
      if (folderRef.current !== next) return;
      setView(row);
      setFolder(next);
      setOpen(null);
      setPicked([]);
      setDests(null);
      setQuery("");
      setError(null);
    } catch (err) {
      if (folderRef.current === next) folderRef.current = before;
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Папка не открылась", en: "Could not open the folder", kk: "Қапшықты ашу мүмкін болмады" }));
    }
  }

  async function removePicked() {
    const ids = picked;
    if (!ids.length || busy) return;
    if (!window.confirm(tx({ ru: `Удалить файлы: ${ids.length}? Вернуть их будет нельзя.`, en: `Delete ${ids.length} files? This cannot be undone.`, kk: `Файлдарды жою керек пе: ${ids.length}? Қайтару мүмкін болмайды.` }))) return;
    setBusy(true);
    let done = 0;
    try {
      for (const id of ids) {
        setRemoving(`${done + 1} / ${ids.length}`);
        await removeMega({ data: { id, folder } });
        forgetTrack(id);
        done += 1;
      }
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: `Удалено ${done} из ${ids.length}`, en: `Deleted ${done} of ${ids.length}`, kk: `${ids.length} файлдың ${done} жойылды` }));
    } finally {
      setPicked(ids.slice(done));
      setRemoving("");
      setBusy(false);
      await load().catch(() => undefined);
    }
  }

  /** The new copy is complete before the old one goes away. */
  async function swapIn(newId: string, oldId: string, name: string) {
    await removeMega({ data: { id: oldId, folder } });
    forgetTrack(oldId);
    await renameMega({ data: { id: newId, folder, name } });
  }

  async function createFolder() {
    const next = name.trim();
    if (!next) {
      toast(tx({ ru: "Сначала имя папки", en: "Enter a folder name first", kk: "Алдымен қалта атауын жазыңыз" }));
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      setView(await makeMegaFolder({ data: { folder, name: next } }));
      setName("");
      toast(tx({ ru: "Папка создана", en: "Folder created", kk: "Қалта жасалды" }));
    } catch (err) {
      toast.error(localizeKnownUiError(err, readUiLang()) ?? txNow({ ru: "Папка не создалась", en: "Could not create the folder", kk: "Қапшық жасау мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function sendFile(file: File, signal: AbortSignal) {
    setMeter({ name: file.name, file, ratio: 0, loaded: 0, total: file.size });
    return uploadMegaFile(file, folder, (tick) => setMeter({ name: file.name, file, ...tick }), signal);
  }

  async function runFiles(files: File[], ctrl: AbortController) {
    for (let index = 0; index < files.length; index += 1) {
      if (ctrl.signal.aborted) throw new Error("Загрузка отменена");
      const file = files[index];
      if (!file) continue;
      if (file.size < 1 || file.size > 2 * 1024 * 1024 * 1024) {
        toast.error(tx({ ru: "Файл пустой или больше 2 ГБ", en: "The file is empty or larger than 2 GB", kk: "Файл бос немесе 2 ГБ-тан үлкен" }));
        continue;
      }
      let clean = file.name;
      try {
        clean = entryName(file.name);
      } catch (err) {
        toast.error(say(err, { ru: "Так не назвать", en: "This name is not allowed", kk: "Мұндай атау болмайды" }));
        continue;
      }
      const existing = view?.entries.find((entry) => entry.kind === "file" && entry.name === clean);
      if (existing) {
        setDup({ file, existingId: existing.id, name: clean, rest: files.slice(index + 1) });
        return;
      }
      await sendFile(file, ctrl.signal);
    }
  }

  async function upload(files: File[]) {
    if (!files.length || busy) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setMeterKind("up");
    setHeld(null);
    try {
      await runFiles(files, ctrl);
      await load();
    } catch (err) {
      if (err instanceof MegaFinishError) {
        setHeld({ id: err.id });
        toast.error(tx({ ru: "Не удалось сохранить файл", en: "Could not save the file", kk: "Файлды сақтау мүмкін болмады" }));
      } else {
        toast.error(say(err, { ru: "Файл не загрузился", en: "Upload failed", kk: "Файл жүктелмеді" }));
      }
    } finally {
      setMeter(null);
      setMeterKind(null);
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function uploadDirectory(files:File[]) {
    if(!files.length || busy)return;
    if(files.length>300){toast.error('В папке больше 300 файлов');return;}
    if(files.some(file=>!file.webkitRelativePath)){toast.error('Выберите папку в поддерживаемом браузере или загрузите файлы отдельно');return;}
    const ctrl=new AbortController();abortRef.current=ctrl;setBusy(true);setMeterKind('up');const folders=new Map<string,string>();let done=0;
    try {for(const file of files){ctrl.signal.throwIfAborted();const path=file.webkitRelativePath.split('/');if(path.length>10)throw new Error('Слишком много уровней папок');let parent=folder;let key='';for(const segment of path.slice(0,-1)){key+=segment+'/';if(folders.has(key)){parent=folders.get(key)!;continue;}const before=await getMega({data:{folder:parent}});let dir=before.entries.find(item=>item.kind==='folder' && item.name===segment);if(!dir){const next=await makeMegaFolder({data:{folder:parent,name:segment}});dir=next.entries.find(item=>item.kind==='folder'&&item.name===segment);}if(!dir)throw new Error('Папка не создалась');folders.set(key,dir.id);parent=dir.id;}await uploadMegaFile(file,parent,tick=>setMeter({name:`${done+1}/${files.length} · ${file.name}`,file,...tick}),ctrl.signal);done++;}toast.success(`Загружено файлов: ${done}`);}catch(err){toast.error(`${err instanceof Error?err.message:'Не удалось загрузить папку'}. Сохранено файлов: ${done}`);}finally{setMeter(null);setMeterKind(null);setBusy(false);abortRef.current=null;await load().catch(()=>undefined);}
  }

  async function answerDup(choice: "replace" | "both" | "cancel") {
    const ask = dup;
    if (!ask || busy) return;
    setDup(null);
    if (choice === "cancel") {
      if (ask.rest.length) void upload(ask.rest);
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setMeterKind("up");
    try {
      if (choice === "replace") {
        const staged = new File([ask.file], draftName(ask.name), { type: ask.file.type, lastModified: ask.file.lastModified });
        await swapIn(await sendFile(staged, ctrl.signal), ask.existingId, ask.name);
      } else {
        const taken = new Set((view?.entries ?? []).filter((entry) => entry.kind === "file").map((entry) => entry.name));
        const next = siblingName(ask.name, taken);
        await sendFile(new File([ask.file], next, { type: ask.file.type, lastModified: ask.file.lastModified }), ctrl.signal);
      }
      await runFiles(ask.rest, ctrl);
      await load();
    } catch (err) {
      if (err instanceof MegaFinishError) {
        setHeld({ id: err.id, swap: choice === "replace" ? { oldId: ask.existingId, name: ask.name } : undefined });
        toast.error(tx({ ru: "Не удалось сохранить файл", en: "Could not save the file", kk: "Файлды сақтау мүмкін болмады" }));
      } else {
        toast.error(say(err, { ru: "Файл не загрузился", en: "Upload failed", kk: "Файл жүктелмеді" }));
      }
    } finally {
      setMeter(null);
      setMeterKind(null);
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function retryHeld() {
    if (!held || busy) return;
    setBusy(true);
    try {
      await finishMegaClient(held.id);
      if (held.swap) await swapIn(held.id, held.swap.oldId, held.swap.name);
      setHeld(null);
      await load();
    } catch (err) {
      toast.error(say(err, { ru: "Не удалось сохранить файл", en: "Could not save the file", kk: "Файлды сақтау мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function download(id: string, fileName: string, bytes: number) {
    if (busy) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setMeterKind("down");
    setMeter({ name: fileName, ratio: 0, loaded: 0, total: bytes });
    try {
      const how = await downloadMegaFile(id, fileName, bytes, (tick) => setMeter({ name: fileName, ...tick }), ctrl.signal);
      if (how === "cache") toast(tx({ ru: "Файл остался в кэше браузера", en: "The file stayed in the browser cache", kk: "Файл браузер кэшінде қалды" }));
    } catch (err) {
      if (!ctrl.signal.aborted) toast.error(say(err, { ru: "Не удалось скачать", en: "Download failed", kk: "Жүктеп алу мүмкін болмады" }));
    } finally {
      abortRef.current = null;
      setMeter(null);
      setMeterKind(null);
      setBusy(false);
    }
  }

  async function remove(id: string, label: string) {
    if (busy) return;
    if (!window.confirm(tx({ ru: `Удалить «${label}»? Вернуть будет нельзя.`, en: `Delete “${label}”? This cannot be undone.`, kk: `«${label}» жойылсын ба? Қайтару мүмкін болмайды.` }))) return;
    setBusy(true);
    try {
      setView(await removeMega({ data: { id, folder } }));
      forgetTrack(id);
      if (open?.id === id) setOpen(null);
      if (edit?.id === id) setEdit(null);
      setPicked((current) => current.filter((item) => item !== id));
    } catch (err) {
      toast.error(say(err, { ru: "Не удалось убрать", en: "Could not remove", kk: "Алып тастау мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(entry: MegaEntry, nextName: string, audio: AudioPatch | null) {
    const fresh = (id: string) => {
      bumpFileStamp(id);
      dropTags(megaFileUrl(id, "view"));
      void caches.open("vvvion-mega").then((cache) => cache.delete(new Request(`${location.origin}/__vvvion_mega/${id}`))).catch(() => undefined);
      setRev((value) => value + 1);
    };
    let headerStuck = false;
    if (audio?.header) {
      if (nextName !== entry.name) setView(await renameMega({ data: { id: entry.id, folder, name: nextName } }));
      try {
        await stampMegaFile(entry.id, audio.header);
        headerStuck = await confirmMegaStamp(entry.id, audio.header);
      } catch (error) {
        if (!audio.full) throw error;
      }
      if (headerStuck) {
        fresh(entry.id);
        await load();
        return;
      }
      if (!audio.full) throw new Error("Теги не записались");
    }
    if (audio?.full) {
      const draft = draftName(entry.name);
      await renameMega({ data: { id: entry.id, folder, name: draft } });
      try {
        await uploadMegaFile(asFile(audio.full, nextName, entry.mime || "audio/mpeg"), folder);
        setView(await removeMega({ data: { id: entry.id, folder } }));
      } catch (error) {
        await renameMega({ data: { id: entry.id, folder, name: entry.name } }).catch(() => undefined);
        throw error;
      }
      fresh(entry.id);
      await load();
      return;
    }
    if (nextName !== entry.name) setView(await renameMega({ data: { id: entry.id, folder, name: nextName } }));
  }

  if (!view && isNetworkError(error)) return <SectionUnavailable retry={() => void load(null).catch(() => undefined)} />;
  if (!view && error) {
    return (
      <div className="px-4 py-6">
        <p className="text-sm text-danger">{error}</p>
        <button type="button" className="press mt-3 h-10 rounded-xl border border-line px-3 text-sm" onClick={() => void load(null).catch(() => undefined)}>
          {tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}
        </button>
      </div>
    );
  }

  async function siteFiles(from: string | null, signal: AbortSignal): Promise<SiteSource[]> {
    const files: SiteSource[] = [];
    const seen = new Set<string>();
    async function visit(id: string | null, prefix: string, depth: number) {
      signal.throwIfAborted();
      if (depth > 8 || seen.size > 40) throw new Error("Слишком много вложенных папок");
      if (id && seen.has(id)) return;
      if (id) seen.add(id);
      const page = await getMega({ data: { folder: id } });
      for (const item of page.entries) {
        if (item.kind === "folder") await visit(item.id, prefix + item.name + "/", depth + 1);
        else if (isSiteAsset(item.name)) files.push({ path: prefix + item.name, url: href(item.id), mime: item.mime, bytes: item.bytes,
          read: async () => { const asset = await readSiteAsset({ data: { storage: "mega", id: item.id } }); return Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0)); } });
        if (files.length > 300) throw new Error("В папке слишком много файлов для предпросмотра");
      }
    }
    await visit(from, "", 0);
    return files;
  }
  /** In the Android app a site opens in its own viewer, elsewhere over the page. */
  function showSite(next: { folder: string | null; entry?: string; name: string }) {
    if (!appHas("viewSite")) { setSite(next); return; }
    void siteFiles(next.folder, AbortSignal.timeout(30_000)).then((files) => { if (!nativeSite(next.name, next.entry, files)) setSite(next); }, () => setSite(next));
  }
  function look(entry: MegaEntry) {
    if (isPage(entry.name)) showSite({ folder, entry: entry.name, name: entry.name });
    else if (!nativeView(entry.name, href(entry.id))) setOpen(entry);
  }

  function fileActions(entry: MegaEntry): FileAction[] {
    const rows: FileAction[] = [
      ...(entry.kind === "file" && view?.ready && isMusicFile(entry.name, entry.mime) ? musicActions({ src: href(entry.id), name: entry.name, bytes: entry.bytes }, tx) : []),
      {
        label: tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" }),
        icon: <Share2 className="size-4" />,
        disabled: busy || !view?.ready,
        onClick: () => setShare({ id: entry.id, name: entry.name }),
      },
      {
        label: entry.kind === "file" && documentKind(entry.name) ? tx({ ru: "Редактировать", en: "Edit", kk: "Өңдеу" }) : tx({ ru: "Изменить", en: "Edit details", kk: "Мәліметтерді өзгерту" }),
        icon: <Pencil className="size-4" />,
        disabled: busy,
        onClick: () => entry.kind === "file" && documentKind(entry.name) ? setDocument(entry) : setEdit(entry),
      },
    ];
    if(entry.kind === "folder" || /\.html?$/i.test(entry.name)) rows.push({label:tx({ ru: "Предпросмотр сайта", en: "Preview website", kk: "Сайтты алдын ала қарау" }),icon:<Monitor className="size-4"/>,onClick:()=>showSite({folder:entry.kind === "folder"?entry.id:folder,entry:entry.kind === "file"?entry.name:undefined,name:entry.name})});
    if(entry.kind === "file" && documentKind(entry.name)) rows.push({label:tx({ ru: "Переименовать", en: "Rename", kk: "Атауын өзгерту" }),icon:<Pencil className="size-4"/>,onClick:()=>setEdit(entry)});
    if (entry.kind === "file") {
      rows.push({
        label: tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" }),
        icon: <Download className="size-4" />,
        disabled: busy || !view?.ready,
        onClick: () => void download(entry.id, entry.name, entry.bytes),
      });
    }
    rows.push({
      label: tx({ ru: "Удалить", en: "Delete", kk: "Жою" }),
      icon: <Trash2 className="size-4" />,
      disabled: busy || !view?.ready,
      onClick: () => void remove(entry.id, entry.name),
    });
    return rows;
  }

  if (!view) return <PageLoader />;

  const shown = compareFiles(
    view.entries.filter((entry) => matchQuery(entry.name, query)).map((entry) => ({ ...entry, folder: entry.kind === "folder" })),
    sort,
    dir,
  );

  const validUntil = untilLabel(view.until, locale);
  const ratio = view.quota > 0 ? Math.min(1, view.used / view.quota) : 0;

  return (
    <div className="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pt-4 pb-10" data-vv-upload="">
      <section className="rounded-[1.7rem] border border-line bg-elev px-4 py-4">
        <p className="text-xs tracking-[0.22em] text-faint uppercase">{tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })}</p>
        <p className="mt-1 font-serif text-4xl leading-none">
          {mb(view.used, locale)} <span className="text-2xl text-muted">{tx({ ru: `из ${mb(view.quota, locale)} МБ`, en: `of ${mb(view.quota, locale)} MB`, kk: `${mb(view.quota, locale)} МБ ішінен` })}</span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle">
          <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(ratio > 0 ? 4 : 0, ratio * 100)}%` }} />
        </div>
        <p className="mt-2 text-xs text-faint">
          {view.ready ? tx({ ru: "Файлы распределяются по свободным серверам", en: "Files are assigned to available servers", kk: "Файлдар бос серверлерге бөлінеді" }) : tx({ ru: "Сервер ещё не назначен", en: "No server assigned yet", kk: "Сервер әлі тағайындалмады" })}
          {view.active && validUntil ? tx({ ru: ` · до ${validUntil}`, en: ` · until ${validUntil}`, kk: ` · ${validUntil} күніне дейін` }) : !view.active && view.until ? tx({ ru: " · срок вышел, файлы ещё можно скачать", en: " · expired, files can still be downloaded", kk: " · мерзімі аяқталды, файлдарды әлі жүктеп алуға болады" }) : ""}
        </p>
        <p className="mt-1 text-xs text-muted">{tx({ ru: "Короткий обрыв сети не сбрасывает загрузку и скачивание: оборванный кусок повторяется сам. Файл до 20 МБ можно прислать и боту в Telegram — он ляжет в корень.", en: "A short network dip does not restart an upload or a download: the broken piece is sent again. A file up to 20 MB can also go to the Telegram bot and lands in the root.", kk: "Желі қысқа үзілсе, жүктеу басынан басталмайды: үзілген бөлік қайта кетеді. 20 МБ-қа дейінгі файлды Telegram ботына жіберуге болады — ол түбірге түседі." })}</p>
        {!view.active ? (
          view.verified ? (
            <button type="button" disabled={busy} className="press mt-3 h-10 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" onClick={() => void buy()}>
              <span className="inline-flex items-center gap-1.5"><VubleIcon />{tx({ ru: `${view.until ? "Продлить" : "Купить"} за ${view.price} вуб.`, en: `${view.until ? "Renew" : "Buy"} for ${view.price} Vubli`, kk: `${view.price} вуб. ${view.until ? "ұзарту" : "сатып алу"}` })}</span>
            </button>
          ) : (
            <div className="mt-3">
              <p className="mb-2 flex items-center gap-1.5 text-sm tabular-nums"><VubleIcon />{view.price} вуб.</p>
              <VerifyMailButton onVerified={() => void load(null)} />
            </div>
          )
        ) : null}
        {!view.ready && view.active ? <p className="mt-3 text-sm text-muted">{tx({ ru: "Диск ещё не готов. Загрузка откроется, когда сервер ответит.", en: "The disk isn’t ready yet. Uploads open once the server responds.", kk: "Диск әлі дайын емес. Сервер жауап бергенде жүктеу ашылады." })}</p> : null}
      </section>
      {view.crumbs.map((crumb, index) => <BackStep key={crumb.id} onBack={() => void openFolder(view.crumbs[index - 1]?.id ?? null)} />)}
      {view.crumbs.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-1 text-sm">
          <button type="button" className="press min-h-10 px-1 text-muted" onClick={() => void openFolder(null)}>
            {tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })}
          </button>
          {view.crumbs.map((crumb) => (
            <button key={crumb.id} type="button" className="press min-h-10 px-1 text-muted" onClick={() => void openFolder(crumb.id)}>
              <span className="text-faint"> / </span>
              {crumb.name}
            </button>
          ))}
        </div>
      ) : null}
      {view.active ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={tx({ ru: "Имя папки", en: "Folder name", kk: "Қалта аты" })}
            maxLength={80}
            className="field h-10 min-w-0 flex-1 rounded-xl text-sm"
            onKeyDown={(event) => {
              if (event.key === "Enter") void createFolder();
            }}
          />
          <button type="button" disabled={busy || !view.ready} className="press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm disabled:opacity-40" onClick={() => void createFolder()}>
            <FolderPlus className="size-4" />
            {tx({ ru: "Папка", en: "Folder", kk: "Қалта" })}
          </button>
          <label className="press inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-line px-3 text-sm">{tx({ ru: "Загрузить папку", en: "Upload folder", kk: "Қалтаны жүктеу" })}<input type="file" multiple className="hidden" disabled={busy||!view.ready} {...{webkitdirectory:'',directory:''}} onChange={event=>{const files=[...event.target.files??[]];event.target.value='';void uploadDirectory(files);}}/></label>
          <label className="press inline-flex h-10 cursor-pointer items-center rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg">
            {tx({ ru: "Загрузить", en: "Upload", kk: "Жүктеу" })}
            <input
              id="mega-disk-file"
              type="file"
              multiple
              className="hidden"
              disabled={busy || !view.ready}
              onChange={(event) => {
                const list = Array.from(event.target.files ?? []);
                event.target.value = "";
                void upload(list);
              }}
            />
          </label>
          {folder ? (
            <button
              type="button"
              className="press inline-flex h-10 items-center gap-1.5 rounded-xl border border-line px-3 text-sm"
              onClick={() => {
                const crumb = view.crumbs[view.crumbs.length - 1];
                if (crumb) setShare(crumb);
              }}
            >
              <Share2 className="size-4" />
              {tx({ ru: "Ссылка", en: "Link", kk: "Сілтеме" })}
            </button>
          ) : null}
        </div>
      ) : null}
      {view.active ? <MegaUrlImport folder={folder} ready={view.ready} onDone={() => void load().catch(() => undefined)} /> : null}
      {view.entries.some((entry) => entry.kind === "file") ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="press min-h-10 rounded-xl px-2 text-xs text-muted"
            onClick={() => setPicked(shown.filter((entry) => entry.kind === "file").map((entry) => entry.id))}
          >
            {tx({ ru: "Выбрать все", en: "Select all", kk: "Бәрін таңдау" })}
          </button>
          {picked.length > 0 ? (
            <>
              <span className="text-xs text-faint">{tx({ ru: `Выбрано ${picked.length}`, en: `Selected ${picked.length}`, kk: `Таңдалды ${picked.length}` })}</span>
              <button type="button" className="press min-h-10 rounded-xl bg-accent px-2.5 text-xs font-medium text-accent-fg" disabled={busy} onClick={() => void openMove()}>
                {tx({ ru: "В папку", en: "Into a folder", kk: "Қалтаға" })}
              </button>
              <button type="button" className="press min-h-10 rounded-xl border border-line px-2.5 text-xs text-danger" disabled={busy || !view.ready} onClick={() => void removePicked()}>
                {removing || tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}
              </button>
              <button type="button" className="press min-h-10 rounded-xl px-2 text-xs text-muted" onClick={() => { setPicked([]); setDests(null); }}>
                {tx({ ru: "Снять", en: "Clear", kk: "Алу" })}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {dests ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" className="press min-h-10 rounded-xl border border-line px-2.5 text-xs" disabled={busy || !folder} onClick={() => void sendMove(null)}>
            {tx({ ru: "Корень", en: "Root", kk: "Түбір" })}
          </button>
          {dests.filter((item) => item.id !== folder).map((item) => (
            <button key={item.id} type="button" className="press min-h-10 max-w-40 truncate rounded-xl border border-line px-2.5 text-xs" disabled={busy} onClick={() => void sendMove(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
      ) : null}
      {view.entries.length > 0 ? (
        <FileBar query={query} sort={sort} dir={dir} onQuery={setQuery} onSort={setSort} onDir={() => setDir((value) => (value === "asc" ? "desc" : "asc"))} />
      ) : null}
      {meter ? (
        <div className="mt-3 rounded-2xl border border-line bg-bg p-3">
          <p className="mb-2 text-sm text-muted">{meterKind === "down" ? tx({ ru: "Скачивание", en: "Downloading", kk: "Жүктеп алу" }) : tx({ ru: "Загрузка", en: "Uploading", kk: "Жүктеу" })}</p>
          <UploadMeter view={meter} onCancel={() => abortRef.current?.abort()} />
        </div>
      ) : null}
      {held ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-bg px-3 py-2 text-sm">
          <p className="min-w-0 flex-1">{tx({ ru: "Файл загружен, но не сохранился", en: "The file was uploaded but not saved", kk: "Файл жүктелді, бірақ сақталмады" })}</p>
          <button type="button" className="press h-9 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40" disabled={busy} onClick={() => void retryHeld()}>
            {tx({ ru: "Повторить", en: "Try again", kk: "Қайталау" })}
          </button>
        </div>
      ) : null}
      {view.entries.length === 0 ? <p className="mt-4 px-1 text-sm text-faint">{tx({ ru: "Папка пустая.", en: "The folder is empty.", kk: "Қалта бос." })}</p> : null}
      {view.entries.length > 0 && shown.length === 0 ? <p className="mt-4 px-1 text-sm text-faint">{tx({ ru: "Ничего не нашлось.", en: "Nothing matched.", kk: "Ештеңе табылмады." })}</p> : null}
      <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 [&>li:not([data-tile])]:col-span-full">
        {[...shown.filter((entry) => !isSquare(entry)), ...shown.filter(isSquare)].map((entry) => {
          const kind = fileKind(entry);
          const src = href(entry.id);
          const menu = (
            <FileMenu
              label={entry.name}
              facts={entry.kind === "file" ? { name: entry.name, mime: entry.mime, bytes: entry.bytes, createdAt: entry.createdAt, server: entry.server } : undefined}
              actions={fileActions(entry)}
            />
          );
          if (entry.kind === "file" && isMusicFile(entry.name, entry.mime)) {
            return (
              <TrackRow
                key={entry.id}
                src={src}
                name={entry.name}
                bytes={entry.bytes}
                disabled={!view.ready}
                picked={picked.includes(entry.id)}
                menu={menu}
                onPick={() => toggle(entry.id)}
                onPlay={() => {
                  const songs = shown.filter((item) => item.kind === "file" && isMusicFile(item.name, item.mime));
                  const at = Math.max(0, songs.findIndex((item) => item.id === entry.id));
                  openAlbum(
                    songs.map((item) => ({ src: href(item.id), name: item.name, bytes: item.bytes })),
                    at,
                  );
                }}
              />
            );
          }
          if (isSquare(entry)) {
            const chosen = picked.includes(entry.id);
            return (
              <li key={entry.id} data-tile className={`relative rounded-2xl border bg-bg p-1.5 ${chosen ? "border-accent" : "border-transparent"}`}>
                <FileTile className="[--ft:100%]" name={entry.name} mime={entry.mime} size={entry.bytes} src={kind === "image" && view.ready ? src : null}
                  onOpen={view.ready ? () => isPage(entry.name) ? look(entry) : documentKind(entry.name) ? setDocument(entry) : officeKind(entry.name) ? look(entry) : setOpen(entry) : undefined} />
                <PickMark picked={chosen} onPick={() => toggle(entry.id)} />
                {viewable(entry.name) ? <span className="absolute bottom-0 left-0 max-md:hidden"><ViewButton name={entry.name} disabled={!view.ready} onClick={() => look(entry)} /></span> : null}
                <span className="absolute right-0 bottom-0">{menu}</span>
              </li>
            );
          }
          return (
            <li key={entry.id} className="relative z-0 flex items-center gap-2 rounded-2xl border border-line bg-bg px-3 py-2">
              <button type="button" className="press flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => void openFolder(entry.id)}>
                <Folder className="size-4 shrink-0 text-muted" />
                <span className="truncate text-sm">{entry.name}</span>
              </button>
              {menu}
            </li>
          );
        })}
      </ul>
      {open ? (
        <MegaPreview entry={open} src={href(open.id)} busy={busy} onClose={() => setOpen(null)} onDownload={() => void download(open.id, open.name, open.bytes)} />
      ) : null}
      {document ? <DocumentEditor storage="mega" file={document} onClose={()=>setDocument(null)} onSaved={async()=>{setRev(value=>value+1);await load();}}/> : null}
      {site ? <SitePreview name={site.name} entry={site.entry} onClose={()=>setSite(null)} load={signal=>siteFiles(site.folder,signal)}/> : null}
      {edit ? (
        <FileEditor
          file={{ id: edit.id, name: edit.name, bytes: edit.bytes, src: href(edit.id) }}
          music={edit.kind === "file" && isMusicFile(edit.name, edit.mime)}
          busy={busy}
          onClose={() => setEdit(null)}
          onSave={(nextName, audio) => saveEdit(edit, nextName, audio)}
        />
      ) : null}
      {share ? <ShareBox name={share.name} peek={() => peekMegaLink({ data: share.id })} create={() => shareMega({ data: share.id })} drop={() => dropMegaShare({ data: share.id })} onClose={() => setShare(null)} /> : null}
      {dup ? (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={tx({ ru: "Такое имя уже есть", en: "This name already exists", kk: "Мұндай атау бар" })}>
          <div className="w-full max-w-sm rounded-3xl border border-line bg-elev p-4">
            <p className="text-sm">{tx({ ru: "Такое имя уже есть", en: "This name already exists", kk: "Мұндай атау бар" })}: {dup.name}</p>
            <div className="mt-3 flex flex-col gap-2">
              <button type="button" className="press h-10 rounded-xl bg-accent text-sm font-medium text-accent-fg" onClick={() => void answerDup("replace")}>
                {tx({ ru: "Заменить", en: "Replace", kk: "Ауыстыру" })}
              </button>
              <button type="button" className="press h-10 rounded-xl border border-line text-sm" onClick={() => void answerDup("both")}>
                {tx({ ru: "Сохранить обе", en: "Keep both", kk: "Екеуін де сақтау" })}
              </button>
              <button type="button" className="press h-10 rounded-xl text-sm text-muted" onClick={() => void answerDup("cancel")}>
                {tx({ ru: "Отмена", en: "Cancel", kk: "Болдырмау" })}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
