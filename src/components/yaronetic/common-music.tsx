import { useEffect, useState } from "react";
import { Disc3, Play, Search, SlidersHorizontal, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { ArtistSheet } from "@/components/yaronetic/artist-card";
import { ListenLibrary, SongRow } from "@/components/yaronetic/listen-library";
import { MusicChart } from "@/components/yaronetic/music-chart";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import type { Catalog, CatalogList } from "@/lib/music/catalog";
import { playable, type ListSong } from "@/lib/music/list-core";
import { musicFind } from "@/lib/music/now";
import { yandexSongsOf, type YandexFace, type YandexShelf } from "@/lib/music/yandex";
import { openAlbum, setMode, togglePlay, type Deck } from "@/lib/player/store";

type Found = { text: string; songs: ListSong[]; artists: YandexFace[]; trouble: string };
/** All the music in one place: one search, one chart, the playlists and everything uploaded. What is connected adds to it and is not told apart. */
export function CommonMusic({ deck, shelf, brief, rev, catalog, onCatalog, onDesk, onEdited, onWhole }: {
  deck: Deck; /** Null: no big catalogue is connected. */ shelf: YandexShelf | null; /** Among the other sections: only the first of everything. */ brief: boolean; rev: number;
  catalog: (Catalog & { admin: boolean }) | null; onCatalog: (catalog: Catalog & { admin: boolean }) => void; onDesk: (list: CatalogList | true) => void; onEdited: () => void; onWhole: () => void;
}) {
  const tx = useTx();
  const [find, setFind] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [trouble, setTrouble] = useState(false);
  const [busy, setBusy] = useState("");
  const [artist, setArtist] = useState("");
  const [whole, setWhole] = useState(false);
  const text = find.trim();
  useEffect(() => {
    setTrouble(false);
    if (text.length < 2) { setFound(null); return; }
    let gone = false;
    const timer = window.setTimeout(() => { musicFind({ data: text }).then((next) => { if (!gone) setFound({ text, ...next }); }, () => { if (!gone) setTrouble(true); }); }, 350);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [text]);
  const play = (songs: readonly ListSong[], at: number) => { if (deck.track?.src === songs[at]?.src) { togglePlay(); return; } openAlbum(playable(songs), at); setMode("mini"); };
  async function open(pick: string) {
    setBusy(pick);
    try { const songs = await yandexSongsOf({ data: pick }); if (songs.length) { openAlbum(playable(songs)); setMode("mini"); } else toast(tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Мұнда әзірге бос" })); }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Музыка не открылась", en: "The music did not open", kk: "Музыка ашылмады" })); }
    setBusy("");
  }
  const list = (songs: readonly ListSong[]) => <div className="ls-list">{songs.map((song, at) => <SongRow key={song.src} song={song} onPlay={() => play(songs, at)} />)}</div>;
  const chart = shelf?.chart ?? [], first = brief ? 5 : 10, searching = text.length > 1;
  const title = tx({ ru: "Музыка", en: "Music", kk: "Музыка" });
  return <section className="ls-source" aria-label={title}>
    {artist ? <ArtistSheet name={artist} onClose={() => setArtist("")} /> : null}
    <header><h3>{title}</h3>{brief ? <button type="button" className="press ls-more" onClick={onWhole}>{tx({ ru: "Вся музыка", en: "All music", kk: "Барлық музыка" })}</button> : null}</header>
    <div className="ls-find"><label><Search aria-hidden /><input value={find} maxLength={100} enterKeyHint="search" onChange={(event) => setFind(event.target.value)} placeholder={tx({ ru: "Песня, исполнитель или альбом", en: "A song, an artist or an album", kk: "Ән, орындаушы не альбом" })} aria-label={tx({ ru: "Найти музыку", en: "Find music", kk: "Музыка табу" })} />
      {searching && found?.text !== text && !trouble ? <Spinner /> : null}
      {find ? <button type="button" className="press" aria-label={tx({ ru: "Очистить поиск", en: "Clear the search", kk: "Іздеуді тазалау" })} onClick={() => setFind("")}><X aria-hidden /></button> : null}</label></div>
    {searching && (trouble || found?.trouble) ? <p className="ls-note" role="alert">{found?.trouble || tx({ ru: "Поиск не ответил", en: "The search did not answer", kk: "Іздеу жауап бермеді" })}</p> : null}
    {searching && found ? <>
      {found.artists.length ? <div className="ls-row" data-no-swipe>{found.artists.map((row) => <button key={row.name} type="button" className="press ls-card" onClick={() => setArtist(row.name)}>
        <span className="ls-art"><UserRound aria-hidden />{row.image ? <img src={row.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{row.name}</b><small>{tx({ ru: "Исполнитель", en: "Artist", kk: "Орындаушы" })}</small></button>)}</div> : null}
      {found.songs.length ? list(found.songs) : found.artists.length || found.trouble ? null : <p className="ls-note">{tx({ ru: "Ничего не нашлось", en: "Nothing found", kk: "Ештеңе табылмады" })}</p>}
    </> : null}
    {/* Under a search it stays as it was, so that nothing is asked for again. */}
    <div className="ls-part" hidden={searching}>
      {chart.length ? <><h4>{tx({ ru: "Чарт", en: "Chart", kk: "Чарт" })}</h4>{list(whole ? chart : chart.slice(0, first))}
        {chart.length > first ? <button type="button" className="press ls-add ls-desk-open" aria-expanded={whole} onClick={() => setWhole(!whole)}><Play aria-hidden />{whole ? tx({ ru: "Свернуть чарт", en: "Fold the chart", kk: "Чартты жию" }) : tx({ ru: `Весь чарт: ${chart.length}`, en: `The whole chart: ${chart.length}`, kk: `Бүкіл чарт: ${chart.length}` })}</button> : null}</> : <MusicChart deck={deck} />}
      {shelf?.fresh.length ? <><h4>{tx({ ru: "Новые альбомы", en: "New albums", kk: "Жаңа альбомдар" })}</h4>
        <div className="ls-row" data-no-swipe>{shelf.fresh.map((album) => <button key={album.id} type="button" className="press ls-card" disabled={Boolean(busy)} onClick={() => void open(`album:${album.id}`)}>
          <span className="ls-art">{busy === `album:${album.id}` ? <Spinner /> : <Disc3 aria-hidden />}{album.image ? <img src={album.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{album.name}</b><small>{album.artist}</small></button>)}</div></> : null}
      <ListenLibrary deck={deck} source="site" inner brief={brief} title={tx({ ru: "Загруженная музыка", en: "Uploaded music", kk: "Жүктелген музыка" })} rev={rev} onList={catalog?.admin ? onDesk : undefined} onEdited={catalog?.admin ? onEdited : undefined} onReady={onCatalog} />
      {catalog?.admin && !brief ? <button type="button" className="press ls-add ls-desk-open" onClick={() => onDesk(true)}><SlidersHorizontal aria-hidden />{tx({ ru: "Загрузить и собрать музыку", en: "Upload and arrange music", kk: "Музыка жүктеу және құрастыру" })}</button> : null}
    </div>
  </section>;
}
