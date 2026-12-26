import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disc3, Moon, Play, Search, Shuffle, Sparkles, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { ArtistSheet } from "@/components/yaronetic/artist-card";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import { musicLibrary, musicLibrarySongs, scanMusic } from "@/lib/music/library";
import type { Library, LibraryAlbum, LibraryPick } from "@/lib/music/library-core";
import type { ListSong } from "@/lib/music/list-core";
import { openAlbum, setSleep, type Deck } from "@/lib/player/store";

const photo = (url: string) => `/api/link-preview?image=${encodeURIComponent(url)}`;
const play = (songs: readonly ListSong[], at = 0) => openAlbum(songs.map((song) => ({ src: song.src, name: song.file })), at);
const mixed = <T,>(rows: readonly T[]): T[] => { const next = [...rows]; for (let i = next.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j]!, next[i]!]; } return next; };

function AlbumCard({ album, onPlay }: { album: LibraryAlbum; onPlay: () => void }) {
  const { row, info } = useTrackInfo(album.src, album.name);
  return <button ref={(node) => { row.current = node; }} type="button" className="press ls-card" onClick={onPlay}><span className="ls-art"><Disc3 aria-hidden />{info?.cover ? <img src={info.cover} alt="" /> : null}</span><b>{album.name}</b><small>{album.artist}</small></button>;
}

/** The music of the person, sorted by itself: musicians with photos from Wikipedia, albums and playlists by genre. */
export function ListenLibrary({ deck }: { deck: Deck }) {
  const tx = useTx();
  const [data, setData] = useState<Library | null>(null);
  const [left, setLeft] = useState(0);
  const [artist, setArtist] = useState("");
  const [busy, setBusy] = useState("");
  const [sleep, setSleepOpen] = useState(false);
  const [find, setFind] = useState<string | null>(null);
  const [all, setAll] = useState<ListSong[] | null>(null);
  const gone = useRef(false);

  const load = useCallback(() => musicLibrary().then((next) => { if (!gone.current) setData(next); }, () => undefined), []);
  useEffect(() => {
    gone.current = false;
    void (async () => {
      await load();
      // A few files at a time: the page stays quick and shows what is ready.
      for (let step = 0; step < 400 && !gone.current; step += 1) {
        const now = await scanMusic().catch(() => null);
        if (!now || gone.current) return;
        setLeft(now.left);
        if (step % 3 === 0 || !now.left) await load();
        if (!now.left) return;
        await new Promise((done) => setTimeout(done, 400));
      }
    })();
    return () => { gone.current = true; };
  }, [load]);
  useEffect(() => { if (find !== null && !all) musicLibrarySongs({ data: {} }).then(setAll, () => setAll([])); }, [all, find]);

  async function start(id: string, pick: Exclude<LibraryPick, { all: true }> | Record<string, never>, shuffle = false) {
    setBusy(id);
    try {
      const songs = await musicLibrarySongs({ data: pick });
      if (songs.length) play(shuffle ? mixed(songs) : songs);
      else toast(tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Мұнда әзірге бос" }));
    } catch { toast.error(tx({ ru: "Музыка не открылась", en: "The music did not open", kk: "Музыка ашылмады" })); }
    setBusy("");
  }
  const rows = useMemo(() => {
    const words = (find ?? "").trim().toLocaleLowerCase("ru").split(/\s+/).filter(Boolean);
    return words.length ? (all ?? []).filter((song) => { const text = `${song.title} ${song.artist} ${song.file}`.toLocaleLowerCase("ru"); return words.every((word) => text.includes(word)); }).slice(0, 60) : [];
  }, [all, find]);

  if (!data || !data.total && !left) return null;
  const sleeping = deck.sleep !== null;
  const minutes = tx({ ru: "мин", en: "min", kk: "мин" });
  const tool = (id: string, label: string, Icon: typeof Moon, onClick: () => void, on = false) =>
    <button type="button" className="press ls-tool" aria-pressed={id === "sleep" || id === "find" ? on : undefined} onClick={onClick}>{busy === id ? <Spinner /> : <Icon aria-hidden />}<span>{label}</span></button>;
  return <>
    <div className="ls-tools">
      {tool("day", tx({ ru: "Микс дня", en: "Mix of the day", kk: "Күн миксі" }), Sparkles, () => void start("day", { mix: "day" }))}
      {tool("all", tx({ ru: "Перемешать", en: "Shuffle all", kk: "Араластыру" }), Shuffle, () => void start("all", {}, true))}
      {tool("find", tx({ ru: "Найти", en: "Find", kk: "Табу" }), Search, () => setFind(find === null ? "" : null), find !== null)}
      {tool("sleep", tx({ ru: "Таймер сна", en: "Sleep timer", kk: "Ұйқы таймері" }), Moon, () => setSleepOpen(true), sleeping)}
    </div>
    {find !== null ? <div className="ls-find">
      <label><Search aria-hidden /><input autoFocus value={find} maxLength={80} onChange={(event) => setFind(event.target.value)} placeholder={tx({ ru: "Песня или исполнитель", en: "A song or an artist", kk: "Ән не орындаушы" })} aria-label={tx({ ru: "Песня или исполнитель", en: "A song or an artist", kk: "Ән не орындаушы" })} />
        <button type="button" className="press" aria-label={tx({ ru: "Закрыть поиск", en: "Close the search", kk: "Іздеуді жабу" })} onClick={() => setFind(null)}><X aria-hidden /></button></label>
      {find.trim() && all ? rows.length ? <div className="ls-list">{rows.map((song, at) => <div key={song.src} className="ls-ep"><button type="button" className="press" onClick={() => play(rows, at)}><span className="ls-art"><Play aria-hidden /></span><span><b>{song.title || song.file}</b><small>{song.artist || song.file}</small></span></button></div>)}</div>
        : <p className="ls-note">{tx({ ru: "Такой песни нет", en: "No such song", kk: "Мұндай ән жоқ" })}</p> : null}
    </div> : null}
    {left ? <p className="ls-note" role="status">{tx({ ru: `Разбираю музыку: осталось ${left}`, en: `Sorting the music: ${left} left`, kk: `Музыканы реттеудемін: ${left} қалды` })}</p> : null}
    {data.artists.length ? <><h4>{tx({ ru: "Исполнители", en: "Artists", kk: "Орындаушылар" })}</h4>
      <div className="ls-row ls-people" data-no-swipe>{data.artists.map((row) => <button key={row.key} type="button" className="press ls-card" onClick={() => setArtist(row.name)}>
        <span className="ls-art"><UserRound aria-hidden />{row.image ? <img src={photo(row.image)} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{row.name}</b><small>{tx({ ru: `Треков: ${row.count}`, en: `Tracks: ${row.count}`, kk: `Трек: ${row.count}` })}</small></button>)}</div></> : null}
    {data.mixes.length > 1 ? <><h4>{tx({ ru: "Собрано по жанрам", en: "Made by genre", kk: "Жанр бойынша" })}</h4>
      <div className="ls-genres">{data.mixes.filter((mix) => mix.id !== "day").map((mix) => <button key={mix.id} type="button" className="press" onClick={() => void start(mix.id, { mix: mix.id })}>{busy === mix.id ? <Spinner /> : <Play aria-hidden />}<b>{mix.name}</b><small>{mix.count}</small></button>)}</div></> : null}
    {data.albums.length ? <><h4>{tx({ ru: "Альбомы", en: "Albums", kk: "Альбомдар" })}</h4>
      <div className="ls-row" data-no-swipe>{data.albums.map((album) => <AlbumCard key={album.key} album={album} onPlay={() => void start(album.key, { album: album.key })} />)}</div></> : null}
    {artist ? <ArtistSheet name={artist} onClose={() => setArtist("")} /> : null}
    {sleep ? <HoldSheet title={tx({ ru: "Когда остановить музыку", en: "When to stop the music", kk: "Музыканы қашан тоқтату" })} onClose={() => setSleepOpen(false)}><div className="ls-sheet"><div className="ls-genres">
      {[15, 30, 45, 60].map((value) => <button key={value} type="button" className="press" onClick={() => { setSleep({ minutes: value }); setSleepOpen(false); toast(tx({ ru: `Музыка остановится через ${value} мин`, en: `The music stops in ${value} min`, kk: `Музыка ${value} минуттан кейін тоқтайды` })); }}><b>{value} {minutes}</b></button>)}
      <button type="button" className="press" onClick={() => { setSleep({ track: true }); setSleepOpen(false); }}><b>{tx({ ru: "После этого трека", en: "After this track", kk: "Осы тректен кейін" })}</b></button>
      {sleeping ? <button type="button" className="press" onClick={() => { setSleep(null); setSleepOpen(false); }}><b>{tx({ ru: "Выключить таймер", en: "Turn the timer off", kk: "Таймерді өшіру" })}</b></button> : null}
    </div></div></HoldSheet> : null}
  </>;
}
