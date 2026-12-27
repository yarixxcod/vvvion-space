import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronLeft, HardDrive, ImagePlus, ListMusic, ListPlus, Pencil, Plus, RotateCcw, Search, Trash2, Upload, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { ListCard } from "@/components/yaronetic/listen-library";
import { LoaderMark } from "@/components/yaronetic/page-loader";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import { changeMusicCatalog, musicCatalog, musicCatalogDesk, musicCatalogSongs, type Catalog, type CatalogList, type CatalogTrack, type OwnFile } from "@/lib/music/catalog";
import { musicArtist } from "@/lib/music/library";
import type { ListSong } from "@/lib/music/list-core";
import { isMusicFile } from "@/lib/music/tags";
import { squarePicture } from "@/lib/photo/small";
import { getMega, makeMegaFolder } from "@/lib/social/mega";
import { uploadMegaFile } from "@/lib/social/mega-upload";

type Desk = { tracks: CatalogTrack[]; own: OwnFile[]; catalog: Catalog };
type Page = { at: "home" } | { at: "own" } | { at: "track"; track: CatalogTrack } | { at: "list"; list: CatalogList | null } | { at: "artist"; key: string; name: string } | { at: "put"; ids: string[] };
type Tab = "tracks" | "lists" | "artists";
const FOLDER = "Музыка VVVion";
const idOf = (song: ListSong) => song.src.slice("/api/music/".length);
const words = (text: string) => text.trim().toLocaleLowerCase("ru").split(/\s+/).filter(Boolean);
const said = (error: unknown) => toast.error(error instanceof Error && error.message ? error.message : "Не получилось");
type Change = Parameters<typeof changeMusicCatalog>[0]["data"];

/** Finds the folder for uploads on the Megadisk of the administrator, or makes it. */
async function uploadFolder(): Promise<string | null> {
  const find = (rows: { id: string; name: string; kind: string }[]) => rows.find((row) => row.kind === "folder" && row.name === FOLDER)?.id;
  const root = await getMega({ data: { folder: null } });
  if (!root.active) throw new Error("Сначала подключите Мегадиск: музыка хранится на нём");
  return find(root.entries) ?? find((await makeMegaFolder({ data: { folder: null, name: FOLDER } })).entries) ?? null;
}

/** Tools of an administrator: the music, the playlists and the musicians everyone sees in the Listening room. The section is only in Russian, like the admin panel. */
export function MusicDesk({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [desk, setDesk] = useState<Desk | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("tracks");
  const [page, setPage] = useState<Page>({ at: "home" });
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [load, setLoad] = useState<{ name: string; at: number; of: number; ratio: number } | null>(null);
  const stop = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const read = useCallback(async () => {
    try { const [row, catalog] = await Promise.all([musicCatalogDesk(), musicCatalog()]); setDesk({ ...row, catalog }); setFailed(false); } catch { setFailed(true); }
  }, []);
  useEffect(() => { void read(); return () => stop.current?.abort(); }, [read]);

  async function change(data: Change, done?: string): Promise<{ id: string; added: number } | null> {
    if (busy) return null;
    setBusy(true);
    try { const out = await changeMusicCatalog({ data }); await read(); onChanged(); if (done) toast(done); return out; }
    catch (error) { said(error); return null; } finally { setBusy(false); }
  }
  async function upload(files: File[], list = "") {
    const songs = files.filter((file) => isMusicFile(file.name, file.type));
    if (!songs.length) { toast.error("Подходят MP3, M4A, FLAC, OGG, OPUS, WAV и AAC"); return; }
    const control = new AbortController();
    stop.current = control;
    const ready: string[] = [];
    try {
      const folder = await uploadFolder();
      for (const [index, file] of songs.entries()) {
        if (control.signal.aborted) break;
        setLoad({ name: file.name, at: index + 1, of: songs.length, ratio: 0 });
        try { ready.push(await uploadMegaFile(file, folder, ({ ratio }) => setLoad((now) => now && { ...now, ratio }), control.signal)); }
        catch (error) { if (control.signal.aborted) break; toast.error(`${file.name}: ${error instanceof Error ? error.message : "не загрузился"}`); }
      }
    } catch (error) { said(error); }
    setLoad(null);
    stop.current = null;
    if (ready.length) await change({ op: "add", ids: ready, ...(list ? { list } : {}) }, `Добавлено треков: ${ready.length}`);
  }

  const home = () => { setPage({ at: "home" }); setPicked([]); };
  const needle = words(find);
  const tracks = useMemo(() => (desk?.tracks ?? []).filter((row) => { const text = `${row.title} ${row.artist} ${row.album} ${row.file}`.toLocaleLowerCase("ru"); return needle.every((word) => text.includes(word)); }), [desk, needle]);
  const flip = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((item) => item !== id) : [...now, id]));

  return <HoldSheet title="Музыка VVVion" onClose={onClose}>
    <div className="ls-sheet md-desk">
      <input ref={input} type="file" hidden multiple accept="audio/*,.mp3,.m4a,.flac,.ogg,.opus,.wav,.aac" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void upload(files, page.at === "list" ? page.list?.id : ""); }} />
      {failed ? <p className="ls-note" role="alert">Каталог не загрузился. <button type="button" className="underline" onClick={() => void read()}>Повторить</button></p> : !desk ? <LoaderMark className="py-10" /> : <>
        {load ? <div className="md-load" role="status"><span><b>{load.name}</b><small>{load.at} из {load.of}, {Math.round(load.ratio * 100)}%</small></span><button type="button" className="press ls-round" aria-label="Остановить загрузку" onClick={() => stop.current?.abort()}><X aria-hidden /></button><progress max={1} value={load.ratio} /></div> : null}
        {page.at === "home" ? <>
          <div className="lz-chips" role="group" aria-label="Раздел">{([["tracks", `Треки ${desk.tracks.length}`], ["lists", `Плейлисты ${desk.catalog.lists.length}`], ["artists", `Исполнители ${desk.catalog.artists.length}`]] as const).map(([id, name]) => <button key={id} type="button" className="press" aria-pressed={tab === id} onClick={() => { setTab(id); setPicked([]); }}>{name}</button>)}</div>
          {tab === "tracks" ? <>
            <div className="md-pair"><button type="button" className="press ls-main" disabled={Boolean(load) || busy} onClick={() => input.current?.click()}>{busy ? <Spinner /> : <Upload aria-hidden />}Загрузить</button>
              <button type="button" className="press ls-add" disabled={busy} onClick={() => { setPicked([]); setPage({ at: "own" }); }}><HardDrive aria-hidden />С Мегадиска{desk.own.length ? ` · ${desk.own.length}` : ""}</button></div>
            {desk.tracks.length > 6 ? <Find value={find} onChange={setFind} /> : null}
            {picked.length ? <div className="md-bar"><b>Выбрано: {picked.length}</b><button type="button" className="press" onClick={() => setPage({ at: "put", ids: picked })}><ListPlus aria-hidden />В плейлист</button><Sure disabled={busy} onYes={() => void change({ op: "drop", ids: picked }, "Убрано из каталога").then(() => setPicked([]))}>Убрать</Sure></div> : null}
            {tracks.length ? <div className="ls-list">{tracks.slice(0, 200).map((row) => <Row key={row.id} on={picked.includes(row.id)} onPick={() => flip(row.id)} title={row.title || row.file} note={[row.artist, row.album].filter(Boolean).join(", ") || row.file}
              side={<button type="button" className="press ls-round" aria-label={`Изменить: ${row.title}`} onClick={() => setPage({ at: "track", track: row })}><Pencil aria-hidden /></button>} />)}</div>
              : <p className="ls-note">{desk.tracks.length ? "Ничего не нашлось" : "Загрузите первые песни. Название, исполнитель и альбом возьмутся из файла."}</p>}
            <p className="ls-note">Файлы лежат на вашем Мегадиске в папке «{FOLDER}», слушать их могут все. Загружайте музыку, на которую у вас есть права.</p>
          </> : tab === "lists" ? <>
            <button type="button" className="press ls-main" onClick={() => setPage({ at: "list", list: null })}><Plus aria-hidden />Новый плейлист</button>
            <div className="ls-grid">{desk.catalog.lists.map((list) => <ListCard key={list.id} list={list} onPlay={() => setPage({ at: "list", list })} />)}</div>
          </> : <>
            <button type="button" className="press ls-main" onClick={() => setPage({ at: "artist", key: "", name: "" })}><Plus aria-hidden />Новый исполнитель</button>
            <div className="ls-list">{desk.catalog.artists.map((row) => <button key={row.key} type="button" className="press md-person" onClick={() => setPage({ at: "artist", key: row.key, name: row.name })}><span className="ls-art"><UserRound aria-hidden />{row.image ? <img src={row.image} alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} /> : null}</span><span><b>{row.name}</b><small>Треков: {row.count}{row.image ? "" : ", нет фото"}</small></span></button>)}</div>
          </>}
        </> : <>
          <button type="button" className="press md-back" onClick={home}><ChevronLeft aria-hidden />Назад</button>
          {page.at === "own" ? <OwnFiles files={desk.own} busy={busy} onAdd={(ids) => void change({ op: "add", ids }, `Добавлено треков: ${ids.length}`).then((ok) => { if (ok) home(); })} />
            : page.at === "track" ? <TrackForm track={page.track} busy={busy} onSave={(data) => void change({ op: "track", id: page.track.id, ...data }, "Сохранено").then((ok) => { if (ok) home(); })} />
            : page.at === "artist" ? <ArtistForm name={page.name} id={page.key} busy={busy} onSave={(data) => void change({ op: "artist", ...(page.key ? { key: page.key } : {}), ...data }, "Карточка сохранена").then((ok) => { if (ok) home(); })} onReset={() => void change({ op: "artist-reset", key: page.key }, "Карточка снова из Википедии").then((ok) => { if (ok) home(); })} />
            : page.at === "put" ? <div className="ls-list">{desk.catalog.lists.length ? desk.catalog.lists.map((list) => <button key={list.id} type="button" className="press md-person" disabled={busy} onClick={() => void change({ op: "list-put", id: list.id, ids: page.ids }, "Добавлено в плейлист").then((ok) => { if (ok) home(); })}><span className="ls-art"><ListMusic aria-hidden />{list.cover ? <img src={list.cover} alt="" /> : null}</span><span><b>{list.name}</b><small>Треков: {list.count}</small></span></button>) : <p className="ls-note p-4">Сначала создайте плейлист на соседней вкладке.</p>}</div>
            : <ListForm list={page.list} tracks={desk.tracks} busy={busy} loading={Boolean(load)} change={change} onUpload={() => input.current?.click()} onDone={(id) => { if (!id) { home(); setTab("lists"); return; } void musicCatalog().then((next) => { const list = next.lists.find((row) => row.id === id); if (list) setPage({ at: "list", list }); else home(); }, home); }} />}
        </>}
      </>}
    </div>
  </HoldSheet>;
}

function Find({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return <div className="ls-find"><label><Search aria-hidden /><input value={value} maxLength={80} placeholder="Песня, исполнитель, альбом" aria-label="Поиск" onChange={(event) => onChange(event.target.value)} /></label></div>;
}
function Row({ on, onPick, title, note, side }: { on: boolean; onPick: () => void; title: string; note: string; side?: ReactNode }) {
  return <div className="ls-ep"><button type="button" className="press" role="checkbox" aria-checked={on} onClick={onPick}><span className="md-mark" data-on={on || undefined}>{on ? <Check aria-hidden /> : null}</span><span><b>{title}</b><small>{note}</small></span></button>{side}</div>;
}
/** The second tap does it. */
function Sure({ onYes, children, disabled }: { onYes: () => void; children: ReactNode; disabled?: boolean }) {
  const [sure, setSure] = useState(false);
  return <button type="button" className="press text-danger" disabled={disabled} onBlur={() => setSure(false)} onClick={() => { if (sure) { setSure(false); onYes(); } else setSure(true); }}><Trash2 aria-hidden />{sure ? "Точно?" : children}</button>;
}

function OwnFiles({ files, busy, onAdd }: { files: OwnFile[]; busy: boolean; onAdd: (ids: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const rows = files.filter((file) => words(find).every((word) => file.name.toLocaleLowerCase("ru").includes(word)));
  return <>
    <h2>Музыка на вашем Мегадиске</h2>
    {files.length > 6 ? <Find value={find} onChange={setFind} /> : null}
    {rows.length ? <div className="ls-list">{rows.slice(0, 300).map((file) => <Row key={file.id} on={picked.includes(file.id)} onPick={() => setPicked((now) => (now.includes(file.id) ? now.filter((id) => id !== file.id) : [...now, file.id]))} title={file.name.replace(/\.[^.]+$/, "")} note={`${(file.bytes / 1_048_576).toFixed(1)} МБ`} />)}</div>
      : <p className="ls-note">{files.length ? "Ничего не нашлось" : "Вся музыка с Мегадиска уже в каталоге."}</p>}
    {rows.length ? <div className="md-pair md-foot"><button type="button" className="press ls-add" onClick={() => setPicked(picked.length ? [] : rows.slice(0, 200).map((file) => file.id))}>{picked.length ? "Снять выбор" : "Выбрать все"}</button>
      <button type="button" className="press ls-main" disabled={busy || !picked.length} onClick={() => onAdd(picked.slice(0, 200))}>{busy ? <Spinner /> : <Plus aria-hidden />}Добавить{picked.length ? `: ${picked.length}` : ""}</button></div> : null}
  </>;
}

function Field({ label, value, onChange, long, max = 180, hint }: { label: string; value: string; onChange: (text: string) => void; long?: boolean; max?: number; hint?: string }) {
  return <label className="md-field"><span>{label}</span>{long ? <textarea value={value} maxLength={max} rows={4} onChange={(event) => onChange(event.target.value)} /> : <input value={value} maxLength={max} placeholder={hint} onChange={(event) => onChange(event.target.value)} />}</label>;
}
function Save({ busy, off, children }: { busy: boolean; off?: boolean; children: ReactNode }) {
  return <button type="submit" className="press ls-main" disabled={busy || off}>{busy ? <Spinner /> : <Check aria-hidden />}{children}</button>;
}

function TrackForm({ track, busy, onSave }: { track: CatalogTrack; busy: boolean; onSave: (row: { title: string; artist: string; album: string; genre: string }) => void }) {
  const [row, setRow] = useState({ title: track.title, artist: track.artist, album: track.album, genre: track.genre });
  const put = (name: keyof typeof row) => (text: string) => setRow((now) => ({ ...now, [name]: text }));
  return <form className="md-form" onSubmit={(event: FormEvent) => { event.preventDefault(); onSave(row); }}>
    <h2>Трек</h2>
    <Field label="Название" value={row.title} onChange={put("title")} />
    <Field label="Исполнитель" value={row.artist} onChange={put("artist")} hint="Несколько через запятую" />
    <Field label="Альбом" value={row.album} onChange={put("album")} />
    <Field label="Жанр" value={row.genre} onChange={put("genre")} max={80} />
    <Save busy={busy} off={!row.title.trim()}>Сохранить</Save>
  </form>;
}

function Picture({ now, round, onPick }: { now: string; round?: boolean; onPick: (data: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <button type="button" className={`press md-picture${round ? " md-round" : ""}`} onClick={() => input.current?.click()} aria-label="Выбрать картинку">
    {now ? <img src={now} alt="" /> : null}<span><ImagePlus aria-hidden /></span>
    <input ref={input} type="file" hidden accept="image/*" onClick={(event) => event.stopPropagation()} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) squarePicture(file).then(onPick, () => toast.error("Картинка не открылась")); }} />
  </button>;
}

function ArtistForm({ name, id, busy, onSave, onReset }: { name: string; id: string; busy: boolean; onSave: (row: { title: string; about: string; genres: string; photo?: string }) => void; onReset: () => void }) {
  const [row, setRow] = useState({ title: name, about: "", genres: "" });
  const [face, setFace] = useState("");
  const [photo, setPhoto] = useState<string>();
  const [ready, setReady] = useState(!id);
  useEffect(() => { if (!id) return; let gone = false; musicArtist({ data: name }).then((card) => { if (gone) return; setRow({ title: card.title, about: card.text, genres: card.genres.join(", ") }); setFace(card.photo); setReady(true); }, () => { if (!gone) setReady(true); }); return () => { gone = true; }; }, [id, name]);
  if (!ready) return <LoaderMark className="py-8" />;
  return <form className="md-form" onSubmit={(event: FormEvent) => { event.preventDefault(); onSave({ ...row, ...(photo === undefined ? {} : { photo }) }); }}>
    <Picture round now={photo ?? face} onPick={setPhoto} />
    <Field label="Имя" value={row.title} onChange={(title) => setRow((now) => ({ ...now, title }))} max={120} hint="Так же, как в треках" />
    <Field label="Жанры через запятую" value={row.genres} onChange={(genres) => setRow((now) => ({ ...now, genres }))} />
    <Field label="Об исполнителе" value={row.about} onChange={(about) => setRow((now) => ({ ...now, about }))} long max={1_200} />
    <Save busy={busy} off={row.title.trim().length < 2}>Сохранить</Save>
    {id ? <button type="button" className="press ls-add md-center" disabled={busy} onClick={onReset}><RotateCcw aria-hidden />Взять из открытых каталогов заново</button> : null}
  </form>;
}

function ListForm({ list, tracks, busy, loading, change, onUpload, onDone }: { list: CatalogList | null; tracks: CatalogTrack[]; busy: boolean; loading: boolean; change: (data: Change, done?: string) => Promise<{ id: string } | null>; onUpload: () => void; onDone: (id: string) => void }) {
  const tx = useTx();
  const [name, setName] = useState(list?.name ?? "");
  const [about, setAbout] = useState(list?.about ?? "");
  const [cover, setCover] = useState<string>();
  const [songs, setSongs] = useState<ListSong[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const id = list?.id ?? "";
  // "tracks" is new after every change: the songs of the list are read again with it.
  useEffect(() => { if (!id) return; let gone = false; musicCatalogSongs({ data: { list: id } }).then((next) => { if (!gone) setSongs(next); }, () => { if (!gone) setSongs([]); }); return () => { gone = true; }; }, [id, tracks]);
  const have = new Set((songs ?? []).map(idOf));
  const free = tracks.filter((row) => !have.has(row.id) && words(find).every((word) => `${row.title} ${row.artist} ${row.file}`.toLocaleLowerCase("ru").includes(word)));
  return <>
    <form className="md-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void change({ op: "list", ...(id ? { id } : {}), name, about, ...(cover === undefined ? {} : { cover }) }, id ? "Сохранено" : "Плейлист создан").then((out) => { if (out) { setCover(undefined); onDone(out.id); } }); }}>
      <Picture now={cover ?? list?.cover ?? ""} onPick={setCover} />
      <Field label="Название" value={name} onChange={setName} max={80} />
      <Field label="Описание" value={about} onChange={setAbout} max={200} hint="Одна строка под названием" />
      <Save busy={busy} off={!name.trim()}>{id ? "Сохранить" : "Создать"}</Save>
    </form>
    {id ? <>
      <div className="md-pair"><button type="button" className="press ls-add" aria-expanded={adding} onClick={() => { setAdding(!adding); setPicked([]); }}><ListPlus aria-hidden />Из каталога</button><button type="button" className="press ls-add" disabled={loading || busy} onClick={onUpload}><Upload aria-hidden />Загрузить сюда</button></div>
      {adding ? <><Find value={find} onChange={setFind} />
        {free.length ? <div className="ls-list">{free.slice(0, 150).map((row) => <Row key={row.id} on={picked.includes(row.id)} onPick={() => setPicked((now) => (now.includes(row.id) ? now.filter((item) => item !== row.id) : [...now, row.id]))} title={row.title || row.file} note={row.artist || row.file} />)}</div> : <p className="ls-note">Все подходящие треки уже здесь.</p>}
        <button type="button" className="press ls-main md-foot" disabled={busy || !picked.length} onClick={() => void change({ op: "list-put", id, ids: picked.slice(0, 200) }, "Добавлено").then((ok) => { if (ok) { setPicked([]); setAdding(false); } })}><Plus aria-hidden />Добавить{picked.length ? `: ${picked.length}` : ""}</button></>
        : songs === null ? <LoaderMark className="py-6" /> : songs.length ? <div className="ls-list">{songs.map((song) => <div key={song.src} className="ls-ep"><span className="md-song"><b>{song.title || song.file}</b><small>{song.artist}</small></span>
          <button type="button" className="press ls-round" disabled={busy} aria-label={`${tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}: ${song.title}`} onClick={() => void change({ op: "list-take", id, ids: [idOf(song)] })}><X aria-hidden /></button></div>)}</div> : <p className="ls-note">В плейлисте пока нет треков.</p>}
      <div className="md-bar"><Sure disabled={busy} onYes={() => void change({ op: "list-drop", id }, "Плейлист удалён").then((ok) => { if (ok) onDone(""); })}>Удалить плейлист</Sure></div>
    </> : null}
  </>;
}
