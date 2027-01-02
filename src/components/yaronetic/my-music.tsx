import { useEffect, useState } from "react";
import { CloudOff, Heart, Play, Shuffle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SongRow } from "@/components/yaronetic/listen-library";
import { useTx } from "@/lib/lang";
import { playable, type ListSong, type MusicList } from "@/lib/music/list-core";
import { useMusicLists } from "@/lib/music/lists-client";
import { musicListSongs } from "@/lib/music/lists";
import { dropKept, useKeptSongs } from "@/lib/player/kept";
import { openAlbum, setMode, togglePlay, type Deck } from "@/lib/player/store";

const FIRST = 6;
function Shelf({ deck, title, icon: Icon, songs, note, empty, side }: { deck: Deck; title: string; icon: typeof Heart; songs: readonly ListSong[]; note?: string; empty: string; side?: React.ReactNode }) {
  const tx = useTx();
  const [whole, setWhole] = useState(false);
  const play = (rows: readonly ListSong[], at: number) => { if (deck.track?.src === rows[at]?.src) { togglePlay(); return; } openAlbum(playable(rows), at); setMode("mini"); };
  const mix = () => { const rows = songs.map((song) => ({ song, at: Math.random() })).sort((a, b) => a.at - b.at).map(({ song }) => song); openAlbum(playable(rows)); setMode("mini"); };
  return <section className="ls-source" aria-label={title}>
    <header><h3><Icon aria-hidden />{title}</h3>{songs.length ? <small>{songs.length}</small> : null}</header>
    {songs.length ? <>
      <div className="ls-tools" data-two><button type="button" className="press ls-tool" onClick={() => play(songs, 0)}><Play aria-hidden /><span>{tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}</span></button><button type="button" className="press ls-tool" onClick={mix}><Shuffle aria-hidden /><span>{tx({ ru: "Смешать", en: "Shuffle", kk: "Аралас" })}</span></button></div>
      <div className="ls-list">{(whole ? songs : songs.slice(0, FIRST)).map((song, at) => <SongRow key={song.src} song={song} onPlay={() => play(songs, at)} />)}</div>
      {songs.length > FIRST ? <button type="button" className="press ls-add ls-desk-open" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? tx({ ru: "Свернуть", en: "Show less", kk: "Жию" }) : tx({ ru: `Показать все: ${songs.length}`, en: `Show all: ${songs.length}`, kk: `Бәрін көрсету: ${songs.length}` })}</button> : null}
      {note ? <p className="ls-note">{note}</p> : null}{side}
    </> : <p className="ls-note">{empty}</p>}
  </section>;
}

/** What is the person's own: songs with a heart and those that play without a network. */
export function MyMusic({ deck }: { deck: Deck }) {
  const tx = useTx();
  const lists = useMusicLists(), kept = useKeptSongs();
  const list: MusicList | undefined = lists.lists.find((row) => row.kind === "liked");
  const [liked, setLiked] = useState<ListSong[] | null>(null);
  const id = list?.id ?? "", count = lists.liked.size;
  useEffect(() => {
    if (!id) { if (lists.ready) setLiked([]); return; }
    let gone = false;
    musicListSongs({ data: { id } }).then((songs) => { if (!gone) setLiked(songs); }, () => { if (!gone) setLiked((now) => now ?? []); });
    return () => { gone = true; };
  }, [id, count, lists.ready]);
  const size = Math.max(1, Math.round(kept.reduce((sum, row) => sum + row.bytes, 0) / 1_048_576));
  async function clear() { await dropKept(); toast(tx({ ru: "Сохранённые треки удалены", en: "Kept tracks removed", kk: "Сақталған тректер өшірілді" })); }
  return <>
    {liked ? <Shelf deck={deck} icon={Heart} title={tx({ ru: "Мне нравится", en: "Liked", kk: "Ұнайтындар" })} songs={liked.filter((song) => lists.liked.has(song.src))} empty={tx({ ru: "Нажмите сердце в плеере, и песня появится здесь.", en: "Press the heart in the player and the song appears here.", kk: "Плеердегі жүрекшені басыңыз, ән осында шығады." })} /> : null}
    <Shelf deck={deck} icon={CloudOff} title={tx({ ru: "Без сети", en: "Offline", kk: "Желісіз" })} songs={kept}
      note={tx({ ru: `Занято ${size} МБ. Песня сохраняется сама, когда её слушают не в первый раз или она отмечена сердцем.`, en: `${size} MB used. A song is kept by itself when it is played more than once or has a heart.`, kk: `${size} МБ алып тұр. Ән бірнеше рет тыңдалса не жүрекшесі болса, өзі сақталады.` })}
      empty={tx({ ru: "Загруженные на сайт песни, которые вы слушаете часто, сохранятся здесь сами и заиграют без сети.", en: "Songs uploaded to the site that you play often are kept here by themselves and play without a network.", kk: "Сайтқа жүктелген, жиі тыңдайтын әндеріңіз осында өзі сақталып, желісіз ойнайды." })}
      side={<button type="button" className="press ls-add ls-desk-open" onClick={() => void clear()}><Trash2 aria-hidden />{tx({ ru: "Освободить место", en: "Free the space", kk: "Орынды босату" })}</button>} />
  </>;
}
