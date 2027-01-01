import { useEffect, useState } from "react";
import { Disc3, Heart, Play, Search, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { ArtistSheet } from "@/components/yaronetic/artist-card";
import { SongRow } from "@/components/yaronetic/listen-library";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import { playable, type ListSong } from "@/lib/music/list-core";
import { yandexFind, yandexSongsOf, type YandexFace, type YandexShelf, type YandexSong } from "@/lib/music/yandex";
import { openAlbum, setMode, togglePlay, type Deck } from "@/lib/player/store";

/** The big catalogue for the person who has connected it: search, the chart, new albums. */
export function OnlineMusic({ deck, shelf }: { deck: Deck; shelf: YandexShelf }) {
  const tx = useTx();
  const [find, setFind] = useState("");
  const [found, setFound] = useState<{ text: string; songs: YandexSong[]; artists: YandexFace[] } | null>(null);
  const [trouble, setTrouble] = useState("");
  const [busy, setBusy] = useState("");
  const [artist, setArtist] = useState("");
  const [whole, setWhole] = useState(false);
  const text = find.trim();
  useEffect(() => {
    setTrouble("");
    if (text.length < 2) { setFound(null); return; }
    let gone = false;
    const timer = window.setTimeout(() => {
      yandexFind({ data: text }).then((next) => { if (!gone) setFound({ text, ...next }); }, (error: unknown) => { if (!gone) setTrouble(error instanceof Error && error.message ? error.message : "…"); });
    }, 350);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [text]);
  const play = (songs: readonly ListSong[], at: number) => { if (deck.track?.src === songs[at]?.src) { togglePlay(); return; } openAlbum(playable(songs), at); setMode("mini"); };
  async function open(pick: string) {
    setBusy(pick);
    try { const songs = await yandexSongsOf({ data: pick }); if (songs.length) { openAlbum(playable(songs)); setMode("mini"); } else toast(tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Мұнда әзірге бос" })); }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Музыка не открылась", en: "The music did not open", kk: "Музыка ашылмады" })); }
    setBusy("");
  }
  const list = (songs: readonly YandexSong[]) => <div className="ls-list">{songs.map((song, at) => <SongRow key={song.src} song={song} onPlay={() => play(songs, at)} />)}</div>;
  const chart = whole ? shelf.chart : shelf.chart.slice(0, 6);
  return <section className="ls-source" aria-label={tx({ ru: "Музыка", en: "Music", kk: "Музыка" })}>
    {artist ? <ArtistSheet name={artist} onClose={() => setArtist("")} /> : null}
    <div className="ls-find"><label><Search aria-hidden /><input value={find} maxLength={100} enterKeyHint="search" onChange={(event) => setFind(event.target.value)} placeholder={tx({ ru: "Песня, исполнитель или альбом", en: "A song, an artist or an album", kk: "Ән, орындаушы не альбом" })} aria-label={tx({ ru: "Найти музыку", en: "Find music", kk: "Музыка табу" })} />
      {text.length > 1 && found?.text !== text && !trouble ? <Spinner /> : null}
      {find ? <button type="button" className="press" aria-label={tx({ ru: "Очистить поиск", en: "Clear the search", kk: "Іздеуді тазалау" })} onClick={() => setFind("")}><X aria-hidden /></button> : null}</label></div>
    {trouble ? <p className="ls-note" role="alert">{trouble === "…" ? tx({ ru: "Поиск не ответил", en: "The search did not answer", kk: "Іздеу жауап бермеді" }) : trouble}</p> : null}
    {text.length > 1 ? found ? <>
      {found.artists.length ? <div className="ls-row" data-no-swipe>{found.artists.map((row) => <button key={row.name} type="button" className="press ls-card" onClick={() => setArtist(row.name)}>
        <span className="ls-art"><UserRound aria-hidden />{row.image ? <img src={row.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{row.name}</b><small>{tx({ ru: "Исполнитель", en: "Artist", kk: "Орындаушы" })}</small></button>)}</div> : null}
      {found.songs.length ? list(found.songs) : found.artists.length ? null : <p className="ls-note">{tx({ ru: "Ничего не нашлось", en: "Nothing found", kk: "Ештеңе табылмады" })}</p>}
    </> : null : <>
      {shelf.liked ? <button type="button" className="press ls-add ls-desk-open" disabled={Boolean(busy)} onClick={() => void open("liked")}>{busy === "liked" ? <Spinner /> : <Heart aria-hidden />}{tx({ ru: `Мне нравится: ${shelf.liked}`, en: `Liked: ${shelf.liked}`, kk: `Ұнайтындар: ${shelf.liked}` })}</button> : null}
      {shelf.chart.length ? <><h4>{tx({ ru: "Чарт", en: "Chart", kk: "Чарт" })}</h4>{list(chart)}
        {shelf.chart.length > 6 ? <button type="button" className="press ls-add ls-desk-open" aria-expanded={whole} onClick={() => setWhole(!whole)}><Play aria-hidden />{whole ? tx({ ru: "Свернуть чарт", en: "Fold the chart", kk: "Чартты жию" }) : tx({ ru: `Весь чарт: ${shelf.chart.length}`, en: `The whole chart: ${shelf.chart.length}`, kk: `Бүкіл чарт: ${shelf.chart.length}` })}</button> : null}</> : null}
      {shelf.fresh.length ? <><h4>{tx({ ru: "Новые альбомы", en: "New albums", kk: "Жаңа альбомдар" })}</h4>
        <div className="ls-row" data-no-swipe>{shelf.fresh.map((album) => <button key={album.id} type="button" className="press ls-card" disabled={Boolean(busy)} onClick={() => void open(`album:${album.id}`)}>
          <span className="ls-art">{busy === `album:${album.id}` ? <Spinner /> : <Disc3 aria-hidden />}{album.image ? <img src={album.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{album.name}</b><small>{album.artist}</small></button>)}</div></> : null}
    </>}
  </section>;
}
