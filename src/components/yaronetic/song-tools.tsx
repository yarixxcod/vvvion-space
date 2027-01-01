import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Ellipsis, ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { LoaderMark } from "@/components/yaronetic/page-loader";
import { Spinner } from "@/components/yaronetic/spinner";
import { changeMusicCatalog } from "@/lib/music/catalog";
import { trackInfo, trackLook } from "@/lib/music/info";
import type { ListSong } from "@/lib/music/list-core";
import { dropTags } from "@/lib/music/load";
import { squarePicture } from "@/lib/photo/small";
import { forgetTrack, renewTrack } from "@/lib/player/store";

/** The second tap does it. */
export function Sure({ onYes, children, disabled }: { onYes: () => void; children: ReactNode; disabled?: boolean }) {
  const [sure, setSure] = useState(false);
  return <button type="button" className="press text-danger" disabled={disabled} onBlur={() => setSure(false)} onClick={() => { if (sure) { setSure(false); onYes(); } else setSure(true); }}><Trash2 aria-hidden />{sure ? "Точно?" : children}</button>;
}

export function Field({ label, value, onChange, long, max = 180, hint }: { label: string; value: string; onChange: (text: string) => void; long?: boolean; max?: number; hint?: string }) {
  return <label className="md-field"><span>{label}</span>{long ? <textarea value={value} maxLength={max} rows={4} placeholder={hint} onChange={(event) => onChange(event.target.value)} /> : <input value={value} maxLength={max} placeholder={hint} onChange={(event) => onChange(event.target.value)} />}</label>;
}
export function Save({ busy, off, children }: { busy: boolean; off?: boolean; children: ReactNode }) {
  return <button type="submit" className="press ls-main" disabled={busy || off}>{busy ? <Spinner /> : <Check aria-hidden />}{children}</button>;
}

export function Picture({ now, round, onPick }: { now: string; round?: boolean; onPick: (data: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <button type="button" className={`press md-picture${round ? " md-round" : ""}`} onClick={() => input.current?.click()} aria-label="Выбрать картинку">
    {now ? <img src={now} alt="" /> : null}<span><ImagePlus aria-hidden /></span>
    <input ref={input} type="file" hidden accept="image/*" onClick={(event) => event.stopPropagation()} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) squarePicture(file, 1_400, 0.92).then(onPick, () => toast.error("Картинка не открылась")); }} />
  </button>;
}

/** The words, the cover and the removal of one song of the catalogue. For administrators; the server checks it. */
export function SongEditor({ id, art, spare, onDone }: { id: string; /** What the list shows when the file has no cover of its own. */ art?: string; spare?: string; onDone: () => void }) {
  const [row, setRow] = useState<{ title: string; artist: string; album: string; genre: string } | null>(null);
  const [now, setNow] = useState("");
  const [own, setOwn] = useState(false);
  const [cover, setCover] = useState<string>();
  const [busy, setBusy] = useState(false);
  const src = `/api/music/${id}`;
  useEffect(() => {
    let gone = false;
    Promise.all([trackInfo(src, ""), trackLook(src, "", art, spare)]).then(([info, look]) => {
      if (gone) return;
      setRow({ title: info.title, artist: info.artist, album: info.album, genre: info.genre });
      setNow(look.cover ?? "");
      setOwn(Boolean(info.cover?.includes("/api/music/cover")));
    }, () => { if (!gone) setRow({ title: "", artist: "", album: "", genre: "" }); });
    return () => { gone = true; };
  }, [src, art, spare]);
  const put = (name: "title" | "artist" | "album" | "genre") => (text: string) => setRow((last) => last && { ...last, [name]: text });
  async function send(data: Parameters<typeof changeMusicCatalog>[0]["data"], done: string, after: () => void) {
    if (busy) return;
    setBusy(true);
    try { await changeMusicCatalog({ data }); dropTags(src); after(); toast(done); onDone(); }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : "Не получилось"); setBusy(false); }
  }
  if (!row) return <LoaderMark className="py-8" />;
  return <form className="md-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void send({ op: "track", id, ...row, ...(cover === undefined ? {} : { cover }) }, "Сохранено", () => renewTrack(id)); }}>
    <Picture now={cover === undefined ? now : cover} onPick={setCover} />
    {own && cover === undefined ? <button type="button" className="press ls-add md-center" onClick={() => setCover("")}><RotateCcw aria-hidden />Вернуть обложку из файла</button> : null}
    <Field label="Название" value={row.title} onChange={put("title")} />
    <Field label="Исполнитель" value={row.artist} onChange={put("artist")} hint="Несколько через запятую" />
    <Field label="Альбом" value={row.album} onChange={put("album")} />
    <Field label="Жанр" value={row.genre} onChange={put("genre")} max={80} />
    <Save busy={busy} off={!row.title.trim()}>Сохранить</Save>
    <div className="md-bar"><Sure disabled={busy} onYes={() => void send({ op: "drop", ids: [id] }, "Трек удалён", () => forgetTrack(id))}>Удалить из Слушальни</Sure></div>
  </form>;
}

/** The three dots of a song. */
export function SongTools({ song, onChanged }: { song: ListSong; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="press ls-round" aria-label={`Изменить: ${song.title || song.file}`} onClick={() => setOpen(true)}><Ellipsis aria-hidden /></button>
    {open ? <HoldSheet title="Трек" onClose={() => setOpen(false)}><div className="ls-sheet md-desk"><SongEditor id={song.src.slice("/api/music/".length)} art={song.art} spare={song.spare} onDone={() => { setOpen(false); onChanged(); }} /></div></HoldSheet> : null}
  </>;
}
