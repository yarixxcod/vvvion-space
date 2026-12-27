import { FileTile } from "./file-tile";
import { PickMark } from "./pick-mark";
import { ShareBox } from "./share-box";
import { VoicePlayer } from "./voice-player";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { DiskImports } from "./disk-imports";
import { readSiteAsset } from "@/lib/files/documents.fn";
import { isSiteAsset, documentKind } from "@/lib/files/document-kind";
import { isPage, nativeSite, nativeView, viewable } from "@/lib/native-view";
import { ViewButton } from "./view-button";
import { DocumentEditor } from "./document-editor";
import { SitePreview } from "./site-preview";
import { DocPreview } from "@/components/yaronetic/doc-preview";
import { officeKind } from "@/lib/files/office-preview";
import { useEffect, useState, type ReactNode } from "react";
import { Monitor, Download, Folder, FolderPlus, HardDrive, Link2, Pencil, Trash2 } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { toast } from "sonner";
import { ArtistNames } from "@/components/yaronetic/artist-card";
import { FileBar } from "@/components/yaronetic/file-bar";
import { FileEditor, type AudioPatch } from "@/components/yaronetic/file-editor";
import { FileMenu, type FileAction } from "@/components/yaronetic/file-facts";
import { MegaDisk } from "@/components/yaronetic/mega-disk";
import { forgetTrack, openAlbum, useTrackInfo } from "@/components/yaronetic/music-dock";
import { MusicListsSheet } from "@/components/yaronetic/music-lists";
import { musicActions } from "@/components/yaronetic/music-actions";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { compareFiles, matchQuery, type SortDir, type SortKey } from "@/lib/files/order";
import { useCircleNest } from "@/lib/circle-history";
import { txNow, useTx } from "@/lib/lang";
import { bumpFileStamp, dropTags, withStamp } from "@/lib/music/load";
import { isMusicFile, musicBits } from "@/lib/music/tags";
import { buyDiskSpace, deleteDiskFile, deleteDiskFiles, diskOffer, dropDiskShare, getDisk, makeDiskFolder, moveDiskFiles, peekDiskShare, removeDiskFolder, renameDiskFile, renameDiskFolder, shareDisk } from "@/lib/social/disk.fn";
import type { DiskFile, DiskSnapshot } from "@/lib/social/disk";
import { sizeLabel } from "@/lib/share-download";
import { cn } from "@/lib/utils";
import { isNetworkError, loadError } from "@/lib/load-error";

function mb(bytes: number, locale: string) {
  return (bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 });
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function downloadUrl(url: string, name: string) {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(txNow({ ru: "Не удалось скачать", en: "Download failed", kk: "Жүктеп алу мүмкін болмады" }));
  saveBlob(await res.blob(), name);
}

function DiskTrack({ file, src, picked, menu, onPlay, onPick }: { file: DiskFile; src: string; picked: boolean; menu: ReactNode; onPlay: () => void; onPick: () => void }) {
  const tx = useTx();
  const { row, info } = useTrackInfo(src, file.name);
  const title = info?.title || file.name.replace(/\.[^.]+$/, "");
  const artist = info?.artist ?? "";
  const cover = info?.cover ?? null;
  const sub = info ? musicBits(info, file.bytes) : sizeLabel(file.bytes);

  return (
    <li ref={(node) => { row.current = node; }} className="relative z-0 flex items-center gap-2 rounded-2xl border border-line bg-bg px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="relative shrink-0">
          <button type="button" className="press block" onClick={onPlay}>
            {cover ? <img src={cover} alt="" loading="lazy" className="size-14 rounded-xl object-cover" /> : <span className="grid size-14 place-items-center rounded-xl bg-subtle text-sm text-faint">♪</span>}
          </button>
          <button
            type="button"
            aria-pressed={picked}
            aria-label={picked ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алып тастау" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })}
            className={cn("absolute -top-1.5 -left-1.5 z-10 grid size-6 before:absolute before:-inset-2.5 before:content-[''] place-items-center rounded-full border text-[11px] leading-none", picked ? "border-accent bg-accent text-accent-fg" : "border-line bg-bg text-transparent")}
            onClick={onPick}
          >
            ✓
          </button>
        </span>
        <span className="min-w-0 flex-1">
          <button type="button" className="press block w-full truncate text-left text-[0.95rem] leading-snug" onClick={onPlay}>{title}</button>
          {artist ? (
            <span className="mt-0.5 block overflow-x-auto whitespace-nowrap text-[0.8125rem] leading-snug text-faint [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <ArtistNames name={artist} className="text-faint" />
            </span>
          ) : null}
          {sub ? <span className="mt-1 block truncate text-xs leading-none tabular-nums whitespace-nowrap text-faint">{sub}</span> : null}
        </span>
      </div>
      {menu}
    </li>
  );
}

function PlainAudio({ file, src, picked, menu, onPick }: { file: DiskFile; src: string; picked: boolean; menu: ReactNode; onPick: () => void }) {
  const tx = useTx();
  return (
    <li className={cn("rounded-2xl border bg-bg px-3 py-2", picked ? "border-accent" : "border-line")}>
      <div className="flex items-center gap-2">
        <button type="button" aria-pressed={picked} className="press min-h-11 min-w-0 flex-1 text-left text-[0.95rem] leading-snug break-words" onClick={onPick}
          title={picked ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алып тастау" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" })}>{picked ? "✓ " : ""}{file.name}</button>
        {menu}
      </div>
      <VoicePlayer src={src} name={file.name} bytes={file.bytes} surface="bubble" download={false} />
    </li>
  );
}

function OwnDisk() {
  const tx = useTx();
  const locale = tx({ ru: "ru-RU", en: "en-GB", kk: "kk-KZ" });
  const [attempt, setAttempt] = useState(0);
  const [playlists, setPlaylists] = useState(false);
  const [disk, setDisk] = useState<DiskSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cacheNote, setCacheNote] = useState<string | null>(null);
  const [open, setOpen] = useState<DiskFile | null>(null);
  const [edit, setEdit] = useState<DiskFile | null>(null);
  const [document, setDocument] = useState<DiskFile | null>(null);
  const [sheet, setSheet] = useState<DiskFile | null>(null);
  const [site, setSite] = useState<{folder:string|null;entry?:string;name:string}|null>(null);
  const [sort, setSort] = useState<SortKey>("date");
  const [dir, setDir] = useState<SortDir>("desc");
  const [query, setQuery] = useState("");
  const [rev, setRev] = useState(0);
  const [folder, setFolder] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [folderName, setFolderName] = useState("");
  const [moving, setMoving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [offer, setOffer] = useState<{ price: number; bytes: number } | null>(null);
  useEffect(() => {
    let gone = false;
    void diskOffer().then((next) => { if (!gone) setOffer(next); }, () => undefined);
    return () => { gone = true; };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useCircleNest(Boolean(folder), () => {
    setFolder(null);
    setPicked([]);
    setMoving(false);
  });
  useCircleNest(Boolean(open), () => setOpen(null));
  useCircleNest(Boolean(edit), () => setEdit(null));
  useEffect(() => {
    const on = Boolean(folder || open || edit);
    window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: on }));
    return () => {
      window.dispatchEvent(new CustomEvent("vv-circle-nested", { detail: false }));
    };
  }, [folder, open, edit]);

  useEffect(() => {
    let cancelled = false;
    void getDisk()
      .then((next) => {
        if (!cancelled) setDisk(next);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : txNow({ ru: "Диск не открылся", en: "Could not open Disk", kk: "Диск ашылмады" }));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  async function remove(file: DiskFile) {
    if (busy) return;
    if (!window.confirm(tx({ ru: `Убрать «${file.name}» с диска?`, en: `Remove “${file.name}” from Disk?`, kk: `«${file.name}» файлын дискіден алып тастау керек пе?` }))) return;
    setBusy(true);
    try {
      setDisk(await deleteDiskFile({ data: file.id }));
      forgetTrack(file.id);
      if (open?.id === file.id) setOpen(null);
      setPicked((current) => current.filter((id) => id !== file.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Не удалось убрать файл", en: "Could not remove the file", kk: "Файлды алып тастау мүмкін болмады" }));
    } finally {
      setBusy(false);
    }
  }

  async function downloadAll() {
    if (busy) return;
    setBusy(true);
    setCacheNote(tx({ ru: "Кэшируем архив…", en: "Caching the archive…", kk: "Архив кэшке сақталуда…" }));
    try {
      const res = await fetch("/api/disk", { credentials: "same-origin" });
      const type = res.headers.get("content-type") || "";
      if (!res.ok || type.includes("json") || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || tx({ ru: "Архив не собрался", en: "Could not create the archive", kk: "Архив жасалмады" }));
      }
      const total = Number(res.headers.get("content-length") || 0);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        chunks.push(step.value);
        got += step.value.byteLength;
        if (total > 0) setCacheNote(tx({ ru: `Кэш ${Math.min(99, Math.round((got / total) * 100))}%`, en: `Cached ${Math.min(99, Math.round((got / total) * 100))}%`, kk: `Кэшке сақталды: ${Math.min(99, Math.round((got / total) * 100))}%` }));
      }
      const merged = new Uint8Array(got);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const blob = new Blob([merged.buffer as ArrayBuffer], { type: "application/zip" });
      let ready = blob;
      try {
        const cache = await caches.open("vvvion-disk");
        const key = new Request("/__vvvion_disk_zip__");
        await cache.put(key, new Response(blob, { headers: { "content-type": "application/zip" } }));
        const hit = await cache.match(key);
        if (hit) ready = await hit.blob();
        await cache.delete(key);
      } catch {
        ready = blob;
      }
      setCacheNote(null);
      saveBlob(ready, "vvvion-disk.zip");
    } catch (err) {
      setCacheNote(null);
      toast.error(err instanceof Error ? err.message : tx({ ru: "Архив не собрался", en: "Could not create the archive", kk: "Архив жасалмады" }));
    } finally {
      setBusy(false);
    }
  }

  function openDocument(file: DiskFile) {
    if (isPage(file.name)) look(file);
    else if (documentKind(file.name)) setDocument(file);
    else if (officeKind(file.name)) look(file);
    else void downloadUrl(srcOf(file), file.name).catch(() => toast.error(tx({ ru: "Не удалось открыть", en: "Could not open", kk: "Ашу мүмкін болмады" })));
  }

  async function act(work: () => Promise<DiskSnapshot>, fallback: string) {
    if (busy) return false;
    setBusy(true);
    try {
      setDisk(await work());
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removePicked() {
    if (!window.confirm(tx({ ru: `Удалить файлы: ${picked.length}? Вернуть их будет нельзя.`, en: `Delete ${picked.length} files? This cannot be undone.`, kk: `Файлдарды жою керек пе: ${picked.length}? Қайтару мүмкін болмайды.` }))) return;
    const ids = picked;
    if (!await act(() => deleteDiskFiles({ data: ids }), tx({ ru: "Не удалось удалить файлы", en: "Could not delete the files", kk: "Файлдарды жою мүмкін болмады" }))) return;
    ids.forEach((id) => forgetTrack(id));
    setPicked([]);
    setMoving(false);
  }

  async function renameFolder(item: { id: string; name: string }) {
    const next = window.prompt(tx({ ru: "Новое имя папки", en: "New folder name", kk: "Қалтаның жаңа атауы" }), item.name)?.trim();
    if (!next || next === item.name) return;
    await act(() => renameDiskFolder({ data: { id: item.id, name: next } }), tx({ ru: "Папка не переименовалась", en: "Could not rename the folder", kk: "Қалта атауы өзгермеді" }));
  }

  async function buySpace() {
    if (!offer || !window.confirm(tx({ ru: `Добавить ${mb(offer.bytes, locale)} МБ за ${offer.price} вуб.?`, en: `Add ${mb(offer.bytes, locale)} MB for ${offer.price} Vubli?`, kk: `${offer.price} вуб. үшін ${mb(offer.bytes, locale)} МБ қосу керек пе?` }))) return;
    if (await act(async () => { await buyDiskSpace(); return getDisk(); }, tx({ ru: "Место не добавилось", en: "Could not add space", kk: "Орын қосылмады" })))
      toast.success(tx({ ru: "Места стало больше", en: "Space added", kk: "Орын қосылды" }));
  }

  if (error && isNetworkError(error)) return <SectionUnavailable retry={() => {
    setError(null);
    setAttempt((value) => value + 1);
  }} />;
  if (error) return <p className="p-4 text-sm text-danger">{loadError(error, tx({ ru: "Диск не открылся", en: "Could not open Disk", kk: "Диск ашылмады" }))}</p>;
  if (!disk) return <PageLoader />;

  const pool = disk.files.filter((file) => (folder ? file.folderId === folder : !file.folderId));
  const shown = compareFiles(
    pool.filter((file) => matchQuery(file.name, query)).map((file) => ({ ...file, folder: false })),
    sort,
    dir,
  );
  const images = shown.filter((file) => file.kind === "image");
  const documents = shown.filter((file) => file.kind === "file");
  const voices = shown.filter((file) => file.kind === "audio");
  const ratio = disk.quota > 0 ? Math.min(1, disk.used / disk.quota) : 0;

  function srcOf(file: DiskFile) {
    void rev;
    return withStamp(file.url, file.id);
  }

  async function saveEdit(file: DiskFile, name: string, audio: AudioPatch | null) {
    if (name !== file.name) setDisk(await renameDiskFile({ data: { id: file.id, name } }));
    if (audio?.header && !audio.full) throw new Error(tx({ ru: "Теги не записались", en: "Could not save the tags", kk: "Тегтер сақталмады" }));
    if (!audio?.full) return;
    const copy = new ArrayBuffer(audio.full.byteLength);
    new Uint8Array(copy).set(audio.full);
    const body = new FormData();
    body.set("op", "replace");
    body.set("id", file.id);
    body.set("file", new File([copy], name, { type: file.mime || "audio/mpeg" }));
    const res = await fetch("/api/disk", { method: "POST", credentials: "same-origin", body });
    const parsed = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) throw new Error(parsed.message || tx({ ru: "Теги не записались", en: "Could not save the tags", kk: "Тегтер сақталмады" }));
    bumpFileStamp(file.id);
    dropTags(file.url);
    setRev((value) => value + 1);
    setDisk(await getDisk());
  }

  function toggle(id: string) {
    setPicked((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function siteFiles(from: string | null) {
    return (disk?.files ?? []).filter((file) => file.folderId === from && isSiteAsset(file.name)).map((file) => ({
      path: file.name, url: srcOf(file), mime: file.mime, bytes: file.bytes,
      read: async () => { const asset = await readSiteAsset({ data: { storage: "disk", id: file.id } }); return Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0)); },
    }));
  }
  /** In the Android app a site opens in its own viewer, elsewhere over the page. */
  function showSite(next: { folder: string | null; entry?: string; name: string }) {
    if (!nativeSite(next.name, next.entry, siteFiles(next.folder))) setSite(next);
  }
  function look(file: DiskFile) {
    if (isPage(file.name)) showSite({ folder: file.folderId, entry: file.name, name: file.name });
    else if (nativeView(file.name, srcOf(file))) return;
    else if (officeKind(file.name)) setSheet(file);
    else setDocument(file);
  }
  function diskMenu(file: DiskFile) {
    const actions: FileAction[] = [
      ...(file.kind === "audio" && isMusicFile(file.name, file.mime) ? musicActions({ src: srcOf(file), name: file.name, bytes: file.bytes }, tx) : []),
      { label: documentKind(file.name) ? tx({ ru: "Редактировать", en: "Edit", kk: "Өңдеу" }) : tx({ ru: "Изменить", en: "Edit details", kk: "Мәліметтерді өзгерту" }), icon: <Pencil className="size-4" />, disabled: busy, onClick: () => documentKind(file.name) ? setDocument(file) : setEdit(file) },
      ...(documentKind(file.name) ? [{label:tx({ ru: "Переименовать", en: "Rename", kk: "Атауын өзгерту" }),icon:<Pencil className="size-4"/>,onClick:()=>setEdit(file)}] : []),
      ...(/\.html?$/i.test(file.name) ? [{label:tx({ ru: "Предпросмотр сайта", en: "Preview website", kk: "Сайтты алдын ала қарау" }),icon:<Monitor className="size-4"/>,onClick:()=>look(file)}] : []),
      {
        label: tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" }),
        icon: <Download className="size-4" />,
        onClick: () => void downloadUrl(withStamp(`${file.url}?dl=1`, file.id), file.name).catch(() => toast.error(tx({ ru: "Не удалось скачать", en: "Download failed", kk: "Жүктеп алу мүмкін болмады" }))),
      },
      {
        label: picked.includes(file.id) ? tx({ ru: "Снять выбор", en: "Deselect", kk: "Таңдауды алып тастау" }) : tx({ ru: "Выбрать", en: "Select", kk: "Таңдау" }),
        icon: <span className="text-sm">{picked.includes(file.id) ? "✓" : "○"}</span>,
        onClick: () => toggle(file.id),
      },
      { label: tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" }), icon: <Trash2 className="size-4" />, disabled: busy, onClick: () => void remove(file) },
    ];
    return <FileMenu label={file.name} facts={{ name: file.name, mime: file.mime, bytes: file.bytes, createdAt: file.createdAt }} actions={actions} />;
  }

  async function moveTo(folderId: string | null) {
    if (!picked.length || busy) return;
    setBusy(true);
    try {
      setDisk(await moveDiskFiles({ data: { ids: picked, folderId } }));
      setPicked([]);
      setMoving(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tx({ ru: "Не удалось переместить", en: "Could not move", kk: "Жылжытылмады" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pt-4 pb-10" data-vv-upload="">
      <section className="rounded-[1.7rem] border border-line bg-elev px-4 py-4">
        <p className="text-xs tracking-[0.22em] text-faint uppercase">{tx({ ru: "Диск", en: "Disk", kk: "Диск" })}</p>
        <p className="mt-1 font-serif text-4xl leading-none">
          {mb(disk.used, locale)} <span className="text-2xl text-muted">{tx({ ru: `из ${mb(disk.quota, locale)} МБ`, en: `of ${mb(disk.quota, locale)} MB`, kk: `${mb(disk.quota, locale)} МБ ішінен` })}</span>
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle">
          <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(ratio > 0 ? 4 : 0, ratio * 100)}%` }} />
        </div>
        <p className="mt-2 text-xs text-faint">{tx({ ru: "Сюда сами складываются картинки и голосовые из чата. Нет места — новые картинки не рисуются.", en: "Pictures and voice notes from the chat land here on their own. No space means no new pictures.", kk: "Чаттағы сурет пен дауыс осында өзі түседі. Орын болмаса, жаңа сурет салынбайды." })}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-40"
            disabled={busy || disk.files.length === 0}
            onClick={() => void downloadAll()}
          >
            <Download className="size-4" />
            {cacheNote ?? tx({ ru: "Скачать всё архивом", en: "Download everything", kk: "Бәрін архивпен жүктеу" })}
          </button>
          <button
            type="button"
            className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
            disabled={busy}
            onClick={() => setSharing(true)}
          >
            <Link2 className="size-4" />
            {tx({ ru: "Общая ссылка", en: "Shared link", kk: "Ортақ сілтеме" })}
          </button>
          {offer ? (
            <button type="button" className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-40" disabled={busy} onClick={() => void buySpace()}>
              <HardDrive className="size-4" />
              {tx({ ru: `+${mb(offer.bytes, locale)} МБ`, en: `+${mb(offer.bytes, locale)} MB`, kk: `+${mb(offer.bytes, locale)} МБ` })}
            </button>
          ) : null}
        </div>
      </section>

      <DiskImports folder={folder} onSaved={async()=>setDisk(await getDisk())}/>
      <section className="mt-3 rounded-3xl border border-line bg-bg px-3 py-3">
        {folder ? (
          <button type="button" className="press mb-2 text-sm text-muted" onClick={() => { setFolder(null); setPicked([]); setMoving(false); }}>
            ← {tx({ ru: "Все файлы", en: "All files", kk: "Барлық файл" })}
          </button>
        ) : disk.folders.length > 0 ? (
          <ul className="mb-2 space-y-1">
            {disk.folders.map((item) => (
              <li key={item.id} className="flex items-center gap-2">
                <button type="button" className="press flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => { setFolder(item.id); setPicked([]); setMoving(false); }}>
                  <Folder className="size-4 shrink-0 text-muted" />
                  <span className="truncate text-sm">{item.name}</span>
                </button>
                {disk.files.some(file=>file.folderId===item.id && /\.html?$/i.test(file.name)) ? <button type="button" className="min-h-11 rounded-xl border border-line px-3 text-xs" onClick={()=>showSite({folder:item.id,name:item.name})}>{tx({ ru: "Открыть сайт", en: "Open website", kk: "Сайтты ашу" })}</button> : null}
                <button type="button" className="press grid size-11 place-items-center rounded-lg text-muted" disabled={busy} onClick={() => void renameFolder(item)}
                  aria-label={tx({ ru: `Переименовать папку ${item.name}`, en: `Rename folder ${item.name}`, kk: `${item.name} қалтасының атауын өзгерту` })}>
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  className="press grid size-11 place-items-center rounded-lg text-muted"
                  aria-label={tx({ ru: "Убрать папку", en: "Remove folder", kk: "Қалтаны алу" })}
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(tx({ ru: `Убрать папку «${item.name}»? Файлы останутся в корне.`, en: `Remove “${item.name}”? Files stay at the root.`, kk: `«${item.name}» қалтасын алу керек пе? Файлдар түбірде қалады.` }))) return;
                    setBusy(true);
                    void removeDiskFolder({ data: item.id })
                      .then((next) => {
                        setDisk(next);
                        if (folder === item.id) setFolder(null);
                      })
                      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : tx({ ru: "Папка не убралась", en: "The folder stayed", kk: "Қалта кетпеді" })))
                      .finally(() => setBusy(false));
                  }}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex gap-2">
          <input
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            placeholder={tx({ ru: "Новая папка", en: "New folder", kk: "Жаңа қалта" })}
            maxLength={80}
            className="field h-10 min-w-0 flex-1 rounded-xl text-sm"
          />
          <button
            type="button"
            className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-40"
            disabled={busy || !folderName.trim()}
            onClick={() => {
              setBusy(true);
              void makeDiskFolder({ data: folderName.trim() })
                .then((next) => {
                  setDisk(next);
                  setFolderName("");
                })
                .catch((err: unknown) => toast.error(err instanceof Error ? err.message : tx({ ru: "Папка не создалась", en: "The folder was not created", kk: "Қалта жасалмады" })))
                .finally(() => setBusy(false));
            }}
          >
            <FolderPlus className="size-4" />
            {tx({ ru: "Папка", en: "Folder", kk: "Қалта" })}
          </button>
        </div>
        {pool.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="press min-h-10 rounded-xl px-2 text-xs text-muted" onClick={() => setPicked(shown.map((file) => file.id))}>
              {tx({ ru: "Выбрать все", en: "Select all", kk: "Бәрін таңдау" })}
            </button>
            {picked.length > 0 ? (
              <>
                <span className="text-xs text-faint">{tx({ ru: `Выбрано ${picked.length}`, en: `Selected ${picked.length}`, kk: `Таңдалды ${picked.length}` })}</span>
                <button type="button" className="press min-h-10 rounded-xl bg-accent px-2.5 text-xs font-medium text-accent-fg" onClick={() => setMoving((value) => !value)}>
                  {tx({ ru: "В папку", en: "Into a folder", kk: "Қалтаға" })}
                </button>
                <button type="button" className="press min-h-10 rounded-xl border border-line px-2.5 text-xs text-danger" disabled={busy} onClick={() => void removePicked()}>
                  {tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}
                </button>
                <button type="button" className="press min-h-10 rounded-xl px-2 text-xs text-muted" onClick={() => { setPicked([]); setMoving(false); }}>
                  {tx({ ru: "Снять", en: "Clear", kk: "Алу" })}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {moving ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="press min-h-10 rounded-xl border border-line px-2.5 text-xs" disabled={busy} onClick={() => void moveTo(null)}>
              {tx({ ru: "Корень", en: "Root", kk: "Түбір" })}
            </button>
            {disk.folders.filter((item) => item.id !== folder).map((item) => (
              <button key={item.id} type="button" className="press min-h-10 max-w-40 truncate rounded-xl border border-line px-2.5 text-xs" disabled={busy} onClick={() => void moveTo(item.id)}>
                {item.name}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {disk.files.length === 0 ? (
        <p className="mt-4 px-1 text-sm text-faint">{tx({ ru: "Пока пусто. Нарисуйте картинку в чате или запишите голос.", en: "Nothing yet. Draw a picture in the chat or record a voice.", kk: "Әзірге бос. Чатта сурет салыңыз немесе дауыс жазыңыз." })}</p>
      ) : (
        <FileBar query={query} sort={sort} dir={dir} onQuery={setQuery} onSort={setSort} onDir={() => setDir((value) => (value === "asc" ? "desc" : "asc"))} />
      )}
      {disk.files.length > 0 && shown.length === 0 ? <p className="mt-4 px-1 text-sm text-faint">{tx({ ru: "Ничего не нашлось.", en: "Nothing matched.", kk: "Ештеңе табылмады." })}</p> : null}

      {images.length > 0 ? (
        <section className="mt-4">
          <h3 className="px-1 text-sm font-medium">{tx({ ru: "Картинки", en: "Pictures", kk: "Суреттер" })}</h3>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {images.map((file) => (
              <li key={file.id} className={cn("relative overflow-hidden rounded-2xl border bg-bg", picked.includes(file.id) ? "border-accent" : "border-line")}>
                <PickMark picked={picked.includes(file.id)} onPick={() => toggle(file.id)} />
                <button type="button" className="block w-full" onClick={() => setOpen(file)}>
                  <img src={srcOf(file)} alt={file.name} loading="lazy" className="aspect-square w-full object-cover" />
                </button>
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <p className="min-w-0 flex-1 text-xs leading-snug break-words text-muted">{file.name}</p>
                  {diskMenu(file)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {documents.length > 0 ? (
        <section className="mt-4">
          <h3 className="px-1 text-sm font-medium">{tx({ ru: "Файлы", en: "Files", kk: "Файлдар" })}</h3>
          <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {documents.map((file) => (
              <li key={file.id} className={cn("relative rounded-2xl border bg-bg p-1.5", picked.includes(file.id) ? "border-accent" : "border-transparent")}>
                <FileTile className="[--ft:100%]" name={file.name} mime={file.mime} size={file.bytes} onOpen={() => openDocument(file)} />
                <PickMark picked={picked.includes(file.id)} onPick={() => toggle(file.id)} />
                {viewable(file.name) ? <span className="absolute bottom-0 left-0 max-md:hidden"><ViewButton name={file.name} onClick={() => look(file)} /></span> : null}
                <span className="absolute right-0 bottom-0">{diskMenu(file)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {voices.length > 0 ? (
        <section className="mt-4">
          <div className="flex items-center justify-between">
            <h3 className="px-1 text-sm font-medium">{tx({ ru: "Звук", en: "Sound", kk: "Дыбыс" })}</h3>
            <button type="button" className="press min-h-11 rounded-xl px-3 text-sm text-accent" onClick={() => setPlaylists(true)}>{tx({ ru: "Плейлисты", en: "Playlists", kk: "Плейлисттер" })}</button>
          </div>
          {playlists ? <MusicListsSheet onClose={() => setPlaylists(false)} /> : null}
          <ul className="mt-2 space-y-2">
            {voices.map((file) => {
              const music = isMusicFile(file.name, file.mime);
              const songs = voices.filter((item) => isMusicFile(item.name, item.mime));
              if (music) {
                return (
                  <DiskTrack
                    key={`${file.id}:${rev}`}
                    file={file}
                    src={srcOf(file)}
                    picked={picked.includes(file.id)}
                    menu={diskMenu(file)}
                    onPick={() => toggle(file.id)}
                    onPlay={() => {
                      const at = Math.max(0, songs.findIndex((item) => item.id === file.id));
                      openAlbum(
                        songs.map((item) => ({ src: srcOf(item), name: item.name, bytes: item.bytes })),
                        at,
                      );
                    }}
                  />
                );
              }
              return (
                <PlainAudio key={`${file.id}:${rev}`} file={file} src={srcOf(file)} picked={picked.includes(file.id)} onPick={() => toggle(file.id)} menu={diskMenu(file)} />
              );
            })}
          </ul>
        </section>
      ) : null}

      {open ? (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label={open.name}>
          <div className="flex items-center justify-between gap-2">
            <BackButton onClick={() => setOpen(null)} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} className="text-white" />
            <div className="flex items-center gap-2">
            <button
              type="button"
              className="press inline-flex h-11 items-center gap-2 rounded-2xl bg-elev px-3 text-sm"
              onClick={() => void downloadUrl(withStamp(`${open.url}?dl=1`, open.id), open.name).catch(() => toast.error(tx({ ru: "Не удалось скачать", en: "Download failed", kk: "Жүктеп алу мүмкін болмады" })))}
            >
              <Download className="size-4" />
              {tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}
            </button>
            <button type="button" className="press hidden h-11 rounded-2xl border border-line bg-elev px-3 text-sm md:inline-flex" onClick={() => setOpen(null)}>
              {tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}
            </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2">
            {images.length > 1 ? (
              <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-2xl bg-elev text-lg" aria-label={tx({ ru: "Предыдущая", en: "Previous", kk: "Алдыңғы" })} onClick={() => {
                const at = images.findIndex((file) => file.id === open.id);
                const next = images[(at - 1 + images.length) % images.length];
                if (next) setOpen(next);
              }}>‹</button>
            ) : null}
            <img src={srcOf(open)} alt={open.name} loading="lazy" className="max-h-full max-w-full object-contain" />
            {images.length > 1 ? (
              <button type="button" className="press grid size-11 shrink-0 place-items-center rounded-2xl bg-elev text-lg" aria-label={tx({ ru: "Следующая", en: "Next", kk: "Келесі" })} onClick={() => {
                const at = images.findIndex((file) => file.id === open.id);
                const next = images[(at + 1) % images.length];
                if (next) setOpen(next);
              }}>›</button>
            ) : null}
          </div>
        </div>
      ) : null}
      {sharing ? <ShareBox name={tx({ ru: "Весь диск", en: "Whole Disk", kk: "Бүкіл диск" })} peek={() => peekDiskShare()} create={() => shareDisk()} drop={() => dropDiskShare()} onClose={() => setSharing(false)}
        note={tx({ ru: "Откроются все папки и файлы, в том числе добавленные позже.", en: "This opens every folder and file, including ones added later.", kk: "Кейін қосылғандарымен қоса, барлық қалта мен файл ашылады." })} /> : null}
      {document ? <DocumentEditor storage="disk" file={document} onClose={()=>setDocument(null)} onSaved={async()=>{setRev(value=>value+1);setDisk(await getDisk());}}/> : null}
      {sheet ? (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3" role="dialog" aria-modal="true" aria-label={sheet.name}>
          <div className="flex items-center gap-2">
            <BackButton onClick={() => setSheet(null)} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} className="text-white" />
            <p className="min-w-0 flex-1 truncate text-sm text-white">{sheet.name}</p>
            <button type="button" className="press inline-flex h-11 items-center gap-1.5 rounded-2xl bg-elev px-3 text-sm" onClick={() => void downloadUrl(srcOf(sheet), sheet.name).catch(() => toast.error(tx({ ru: "Не удалось скачать", en: "Download failed", kk: "Жүктеп алу мүмкін болмады" })))}>
              <Download className="size-4" />
              {tx({ ru: "Скачать", en: "Download", kk: "Жүктеп алу" })}
            </button>
          </div>
          <div className="mt-3 min-h-0 flex-1 overflow-auto">
            <DocPreview name={sheet.name} src={srcOf(sheet)} className="h-full" />
          </div>
        </div>
      ) : null}
      {site ? <SitePreview name={site.name} entry={site.entry} onClose={()=>setSite(null)} load={async()=>siteFiles(site.folder)}/> : null}
      {edit ? (
        <FileEditor
          file={{ id: edit.id, name: edit.name, bytes: edit.bytes, src: srcOf(edit) }}
          music={edit.kind === "audio" && isMusicFile(edit.name, edit.mime)}
          busy={busy}
          onClose={() => setEdit(null)}
          onSave={(name, audio) => saveEdit(edit, name, audio)}
        />
      ) : null}
    </div>
  );
}

export function Disk() {
  const tx = useTx();
  const [lane, setLane] = useState<"own" | "mega">("own");
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("view") === "mega" || sessionStorage.getItem("vvvion.disk-lane") === "mega") setLane("mega");
    } catch {
      /* private mode */
    }
  }, []);
  function choose(next: "own" | "mega") {
    setLane(next);
    try {
      sessionStorage.setItem("vvvion.disk-lane", next);
    } catch {
      /* private mode */
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="disk-lanes z-20 flex shrink-0 gap-1 bg-elev px-3 pt-3 pb-2">
        <button
          type="button"
          aria-pressed={lane === "own"}
          className={cn("press h-11 rounded-full px-3 text-sm", lane === "own" ? "bg-accent text-accent-fg" : "text-muted")}
          onClick={() => choose("own")}
        >
          {tx({ ru: "Диск", en: "Disk", kk: "Диск" })}
        </button>
        <button
          type="button"
          aria-pressed={lane === "mega"}
          className={cn("press h-11 rounded-full px-3 text-sm", lane === "mega" ? "bg-accent text-accent-fg" : "text-muted")}
          onClick={() => choose("mega")}
        >
          {tx({ ru: "Мегадиск", en: "Megadisk", kk: "Мегадиск" })}
        </button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {lane === "mega" ? <MegaDisk /> : <OwnDisk />}
        <div aria-hidden className="disk-fade pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-elev to-transparent" />
        <div aria-hidden className="disk-fade pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-elev to-transparent" />
      </div>
    </div>
  );
}
