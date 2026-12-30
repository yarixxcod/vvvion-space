import { useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ImageIcon, Music2, Play, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { ListFace } from "@/components/yaronetic/listen-home";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { Spinner } from "@/components/yaronetic/spinner";
import { txNow, useTx } from "@/lib/lang";
import { musicListSongs } from "@/lib/music/lists";
import { closeAsk, editList, loadMusicLists, newList, useMusicLists } from "@/lib/music/lists-client";
import { playable, type ListSong, type MusicList } from "@/lib/music/list-core";
import { openAlbum } from "@/lib/player/store";
import "./music-player.css";

const failed = (error: unknown) => toast.error(error instanceof Error && error.message ? error.message : txNow({ ru: "Не получилось сохранить", en: "Could not save", kk: "Сақталмады" }));

function useListName() {
  const tx = useTx();
  return (list: MusicList) => (list.kind === "liked" ? tx({ ru: "Любимое", en: "Liked", kk: "Таңдаулы" }) : list.name);
}

function NewList({ songs, onDone }: { songs: ListSong[]; onDone?: () => void }) {
  const tx = useTx();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try { await newList(name, songs); setName(""); onDone?.(); } catch (error) { failed(error); }
    setBusy(false);
  }
  return (
    <form className="vv-list-new" onSubmit={(event) => void submit(event)}>
      <input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder={tx({ ru: "Новый плейлист", en: "New playlist", kk: "Жаңа плейлист" })} aria-label={tx({ ru: "Название плейлиста", en: "Playlist name", kk: "Плейлист атауы" })} />
      <button type="submit" className="press" disabled={!name.trim() || busy} aria-label={tx({ ru: "Создать", en: "Create", kk: "Құру" })}><Plus aria-hidden /></button>
    </form>
  );
}

function SongFace({ song }: { song: ListSong }) {
  const { row, info } = useTrackInfo(song.src, song.file, song.art, song.spare);
  return <span className="vv-list-face" ref={(node) => { row.current = node; }}><Music2 aria-hidden />{info?.cover ? <img src={info.cover} alt="" /> : null}</span>;
}

function Songs({ list, onBack }: { list: MusicList; onBack: () => void }) {
  const tx = useTx();
  const nameOf = useListName();
  const [songs, setSongs] = useState<ListSong[] | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    let gone = false;
    musicListSongs({ data: { id: list.id } }).then((next) => { if (!gone) setSongs(next); }).catch((error: unknown) => { if (!gone) { failed(error); onBack(); } });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per list
  }, [list.id]);
  const play = (at: number) => { if (songs?.length) openAlbum(playable(songs), at); };
  /** The whole playlist wears the cover of this song; pressed again, every song has its own back. */
  function wear(song: ListSong) {
    const off = song.art === song.src;
    setSongs((now) => now?.map(({ art: _, ...rest }) => (off ? rest : { ...rest, art: song.src })) ?? now);
    editList(list.id, "cover", { songs: off ? [] : [song] }).then(() => toast(txNow(off ? { ru: "У каждой песни снова своя обложка", en: "Every song has its own cover again", kk: "Әр әннің өз мұқабасы қайтты" } : { ru: "Обложка плейлиста обновлена", en: "Playlist cover updated", kk: "Плейлист мұқабасы жаңартылды" }))).catch(failed);
  }
  return (
    <>
      <div className="vv-list-head">
        <button type="button" className="press" onClick={onBack} aria-label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })}><ChevronLeft aria-hidden /></button>
        <strong>{nameOf(list)}</strong>
        <button type="button" className="press" disabled={!songs?.length} onClick={() => play(0)} aria-label={tx({ ru: "Слушать всё", en: "Play all", kk: "Барлығын тыңдау" })}><Play aria-hidden /></button>
        {list.kind === "list" ? <button type="button" className="press" onClick={() => { if (!sure) { setSure(true); return; } editList(list.id, "delete").then(onBack).catch(failed); }}
          aria-label={tx({ ru: "Удалить плейлист", en: "Delete the playlist", kk: "Плейлистті жою" })}><Trash2 aria-hidden />{sure ? <span>{tx({ ru: "Точно?", en: "Sure?", kk: "Шынымен бе?" })}</span> : null}</button> : null}
      </div>
      {songs === null ? <p className="vv-list-note"><Spinner /></p> : songs.length ? (
        <ul className="vv-list-rows">
          {songs.map((song, at) => (
            <li key={song.src}>
              <button type="button" className="press vv-list-row" onClick={() => play(at)}>
                <SongFace song={song} />
                <span><b>{song.title || song.file.replace(/\.[^.]+$/, "")}</b>{song.artist ? <small>{song.artist}</small> : null}</span>
              </button>
              {list.kind === "list" ? <button type="button" className="press vv-list-side" aria-pressed={song.art === song.src} aria-label={`${tx({ ru: "Обложка плейлиста", en: "Playlist cover", kk: "Плейлист мұқабасы" })}: ${song.title || song.file}`} onClick={() => wear(song)}><ImageIcon aria-hidden /></button> : null}
              <button type="button" className="press vv-list-side" aria-label={`${tx({ ru: "Убрать", en: "Remove", kk: "Алып тастау" })}: ${song.title || song.file}`}
                onClick={() => { setSongs(songs.filter((item) => item !== song)); editList(list.id, "remove", { songs: [song] }).catch((error: unknown) => { failed(error); setSongs(songs); }); }}><X aria-hidden /></button>
            </li>
          ))}
        </ul>
      ) : <p className="vv-list-note">{tx({ ru: "Здесь пока пусто. Добавьте треки из меню файла или из плеера.", en: "Nothing here yet. Add tracks from the file menu or the player.", kk: "Әзірге бос. Тректерді файл мәзірінен немесе ойнатқыштан қосыңыз." })}</p>}
    </>
  );
}

export function MusicLists() {
  const tx = useTx();
  const nameOf = useListName();
  const { ready, signedOut, lists } = useMusicLists();
  const [open, setOpen] = useState<MusicList | null>(null);
  useEffect(() => { void loadMusicLists(); }, []);
  if (open) return <Songs list={open} onBack={() => setOpen(null)} />;
  if (!ready) return <p className="vv-list-note"><Spinner /></p>;
  if (signedOut) return <p className="vv-list-note">{tx({ ru: "Войдите, чтобы собирать плейлисты.", en: "Sign in to make playlists.", kk: "Плейлист жасау үшін кіріңіз." })}</p>;
  return (
    <>
      <NewList songs={[]} />
      <ul className="vv-list-rows">
        {lists.map((list) => (
          <li key={list.id}>
            <button type="button" className="press vv-list-row" onClick={() => setOpen(list)}>
              <span className="vv-list-face"><ListFace list={list} /></span>
              <span><b>{nameOf(list)}</b><small>{list.count} {tx({ ru: "тр.", en: list.count === 1 ? "track" : "tracks", kk: "трек" })}</small></span>
            </button>
          </li>
        ))}
      </ul>
      {lists.length ? null : <p className="vv-list-note">{tx({ ru: "Плейлистов пока нет.", en: "No playlists yet.", kk: "Плейлист әлі жоқ." })}</p>}
    </>
  );
}

export function MusicListsSheet({ onClose }: { onClose: () => void }) {
  const tx = useTx();
  return <HoldSheet title={tx({ ru: "Плейлисты", en: "Playlists", kk: "Плейлисттер" })} onClose={onClose}><div className="vv-lists">
    <MusicLists />
  </div></HoldSheet>;
}

/** One sheet for the whole site, opened by `askPlaylist`. */
export function AddToList() {
  const tx = useTx();
  const nameOf = useListName();
  const { asking, lists, ready, signedOut } = useMusicLists();
  if (!asking) return null;
  const done = () => { closeAsk(); toast(txNow({ ru: "Добавлено в плейлист", en: "Added to the playlist", kk: "Плейлистке қосылды" })); };
  return (
    <HoldSheet above title={tx({ ru: "Добавить в плейлист", en: "Add to a playlist", kk: "Плейлистке қосу" })} onClose={closeAsk}>
      <div className="vv-lists">
        {!ready ? <p className="vv-list-note"><Spinner /></p> : signedOut ? <p className="vv-list-note">{tx({ ru: "Войдите, чтобы собирать плейлисты.", en: "Sign in to make playlists.", kk: "Плейлист жасау үшін кіріңіз." })}</p> : <>
          <NewList songs={asking} onDone={done} />
          <ul className="vv-list-rows">
            {lists.map((list) => <li key={list.id}><button type="button" className="press vv-list-row" onClick={() => editList(list.id, "add", { songs: asking }).then(done).catch(failed)}>
              <span className="vv-list-face"><ListFace list={list} /></span><span><b>{nameOf(list)}</b><small>{list.count}</small></span>
            </button></li>)}
          </ul>
        </>}
      </div>
    </HoldSheet>
  );
}
