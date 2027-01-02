import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Disc3, HardDrive, Headphones, ListMusic, Moon, Pencil, Play, Search, Shuffle, Sparkles, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { ArtistSheet } from "@/components/yaronetic/artist-card";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { LoaderMark } from "@/components/yaronetic/page-loader";
import { SongTools } from "@/components/yaronetic/song-tools";
import { Spinner } from "@/components/yaronetic/spinner";
import type { Lang } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import { musicCatalog, musicCatalogSongs, type Catalog, type CatalogList } from "@/lib/music/catalog";
import { musicLibrary, musicLibrarySongs, scanMusic } from "@/lib/music/library";
import type { Library, LibraryAlbum } from "@/lib/music/library-core";
import { playable, type ListSong } from "@/lib/music/list-core";
import { openAlbum, setSleep, type Deck } from "@/lib/player/store";

const play = (songs: readonly ListSong[], at = 0) => openAlbum(playable(songs), at);
const mixed = <T,>(rows: readonly T[]): T[] => { const next = [...rows]; for (let i = next.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j]!, next[i]!]; } return next; };

function AlbumCard({ album, onPlay }: { album: LibraryAlbum; onPlay: () => void }) {
  const { row, info } = useTrackInfo(album.src, album.name);
  return <button ref={(node) => { row.current = node; }} type="button" className="press ls-card" onClick={onPlay}><span className="ls-art"><Disc3 aria-hidden />{info?.cover ? <img src={info.cover} alt="" /> : null}</span><b>{album.name}</b><small>{album.artist}</small></button>;
}

export function ListCard({ list, busy, onPlay }: { list: CatalogList; busy?: boolean; onPlay: () => void }) {
  const tx = useTx();
  return <button type="button" className="press ls-card" onClick={onPlay}><span className="ls-art">{busy ? <Spinner /> : <ListMusic aria-hidden />}{list.cover ? <img src={list.cover} alt="" loading="lazy" decoding="async" /> : null}</span>
    <b>{list.name}</b><small>{list.about || tx({ ru: `Треков: ${list.count}`, en: `Tracks: ${list.count}`, kk: `Трек: ${list.count}` })}</small></button>;
}

/** A song in a list: its own cover from the file, the name and who sings. */
/** 1 прослушивание, 12 тыс. прослушиваний */
const playsShort = (n: number, lang: Lang) => n < 1_000 ? String(n) : new Intl.NumberFormat(uiLocale(lang), { notation: "compact", maximumFractionDigits: 1 }).format(n);
export function playsText(n: number, lang: Lang): string {
  const short = playsShort(n, lang);
  if (lang === "kk") return `${short} рет тыңдалды`;
  if (lang === "en") return `${short} ${n === 1 ? "listen" : "listens"}`;
  const form = n >= 1_000 ? "many" : new Intl.PluralRules("ru").select(n);
  return `${short} ${form === "one" ? "прослушивание" : form === "few" ? "прослушивания" : "прослушиваний"}`;
}
export function SongRow({ song, onPlay, side }: { song: ListSong; onPlay: () => void; side?: ReactNode }) {
  const lang = useLang();
  const { row, info } = useTrackInfo(song.src, song.file, song.art, song.spare);
  return <div className="ls-ep"><button ref={(node) => { row.current = node; }} type="button" className="press" onClick={onPlay}>
    <span className="ls-art"><Play aria-hidden />{info?.cover ? <img key={info.cover} src={info.cover} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true; }} /> : null}</span><span><b>{song.title || song.file}</b><small>{song.plays ? <><span>{song.artist || song.file}</span><em title={playsText(song.plays, lang)} aria-label={playsText(song.plays, lang)}><Headphones aria-hidden />{playsShort(song.plays, lang)}</em></> : song.artist || song.file}</small></span></button>{side}</div>;
}

/**
 * Music sorted by itself: musicians with photos, albums and playlists by genre. "site" is the music of VVVion that administrators
 * add for everyone, "mine" are the audio files of the person on the Disk and the Megadisk.
 */
export function ListenLibrary({ deck, source, title, quiet, inner, brief, rev = 0, onReady, onEdited, onList }: { deck: Deck; source: "site" | "mine"; title: string; /** Nothing to show: nothing is said. */ quiet?: boolean; /** Inside the common music: it has the heading and the search already. */ inner?: boolean; /** Only the playlists and what is new. */ brief?: boolean; rev?: number; /** Administrators only: a song was changed or removed. */ onEdited?: () => void; /** Administrators only: a playlist is to be changed. */ onList?: (list: CatalogList) => void; onReady?: (catalog: Catalog & { admin: boolean }) => void }) {
  const tx = useTx();
  const [data, setData] = useState<(Library & Partial<Pick<Catalog, "lists" | "fresh">>) | null>(null);
  const [left, setLeft] = useState(0);
  const [artist, setArtist] = useState("");
  const [busy, setBusy] = useState("");
  const [sleep, setSleepOpen] = useState(false);
  const [find, setFind] = useState<string | null>(null);
  const [all, setAll] = useState<ListSong[] | null>(null);
  const [open, setOpen] = useState(false);
  const tools = (song: ListSong) => onEdited ? <SongTools song={song} onChanged={onEdited} /> : undefined;
  const gone = useRef(false);

  const site = source === "site";
  const faceless = useRef(false);
  faceless.current = Boolean(data?.artists.some((row) => !row.image));
  const ready = useRef(onReady);
  ready.current = onReady;
  const songsOf = useCallback((pick: Record<string, string>) => site ? musicCatalogSongs({ data: pick }) : musicLibrarySongs({ data: pick }), [site]);
  const load = useCallback(async () => {
    try {
      if (site) { const next = await musicCatalog(); if (!gone.current) { setData(next); ready.current?.(next); } }
      else { const next = await musicLibrary(); if (!gone.current) setData(next); }
    } catch { if (!gone.current) setData((now) => now ?? { total: 0, left: 0, artists: [], albums: [], mixes: [] }); }
  }, [site]);
  useEffect(() => {
    gone.current = false;
    void (async () => {
      await load();
      if (site) {
        // Cards of new musicians are made on the server meanwhile.
        for (const pause of [4_000, 8_000, 15_000]) { if (gone.current || !faceless.current) return; await new Promise((done) => setTimeout(done, pause)); if (gone.current) return; await load(); }
        return;
      }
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
  }, [load, site, rev]);
  useEffect(() => setAll(null), [rev]);
  useEffect(() => { if ((find !== null || open) && !all) songsOf({}).then(setAll, () => setAll([])); }, [all, find, open, songsOf]);

  async function start(id: string, pick: Record<string, string>, shuffle = false) {
    setBusy(id);
    try {
      const songs = await songsOf(pick);
      if (songs.length) play(shuffle ? mixed(songs) : songs);
      else toast(tx({ ru: "Здесь пока пусто", en: "Nothing here yet", kk: "Мұнда әзірге бос" }));
    } catch { toast.error(tx({ ru: "Музыка не открылась", en: "The music did not open", kk: "Музыка ашылмады" })); }
    setBusy("");
  }
  const rows = useMemo(() => {
    const words = (find ?? "").trim().toLocaleLowerCase("ru").split(/\s+/).filter(Boolean);
    return words.length ? (all ?? []).filter((song) => { const text = `${song.title} ${song.artist} ${song.file}`.toLocaleLowerCase("ru"); return words.every((word) => text.includes(word)); }).slice(0, 60) : [];
  }, [all, find]);

  if (!data) return site || quiet ? null : <LoaderMark className="py-6" />;
  if (!data.total && !left) return site || quiet ? null : <div className="ls-empty">
    <HardDrive className="size-7 text-accent" aria-hidden /><strong>{tx({ ru: "Вашей музыки пока нет", en: "None of your music yet", kk: "Сіздің музыкаңыз әзірге жоқ" })}</strong>
    <p>{tx({ ru: "Загрузите песни на Мегадиск или Диск. Они сами разложатся здесь по исполнителям, альбомам и жанрам.", en: "Upload songs to the Megadisk or the Disk. They sort themselves here by artist, album and genre.", kk: "Әндерді Мегадискіге не Дискіге жүктеңіз. Олар осында орындаушы, альбом және жанр бойынша реттеледі." })}</p>
    <a className="press ls-main" href="/disk"><HardDrive aria-hidden />{tx({ ru: "Открыть Хранилище", en: "Open Storage", kk: "Қойманы ашу" })}</a>
  </div>;
  const sleeping = deck.sleep !== null;
  const minutes = tx({ ru: "мин", en: "min", kk: "мин" });
  const tool = (id: string, label: string, Icon: typeof Moon, onClick: () => void, on = false) =>
    <button type="button" className="press ls-tool" aria-pressed={id === "sleep" || id === "find" ? on : undefined} onClick={onClick}>{busy === id ? <Spinner /> : <Icon aria-hidden />}<span>{label}</span></button>;
  return <section className={inner ? "ls-part" : "ls-source"} aria-label={title}>
    {inner ? null : <header><h3>{title}</h3><small>{tx({ ru: `Треков: ${data.total}`, en: `Tracks: ${data.total}`, kk: `Трек: ${data.total}` })}</small></header>}
    {brief ? null : <div className="ls-tools" data-three={inner || undefined}>
      {tool("day", tx({ ru: "Микс дня", en: "Mix of the day", kk: "Күн миксі" }), Sparkles, () => void start("day", { mix: "day" }))}
      {tool("all", tx({ ru: "Смешать", en: "Shuffle", kk: "Аралас" }), Shuffle, () => void start("all", {}, true))}
      {inner ? null : tool("find", tx({ ru: "Найти", en: "Find", kk: "Табу" }), Search, () => setFind(find === null ? "" : null), find !== null)}
      {tool("sleep", tx({ ru: "Таймер сна", en: "Sleep timer", kk: "Ұйқы таймері" }), Moon, () => setSleepOpen(true), sleeping)}
    </div>}
    {find !== null ? <div className="ls-find">
      <label><Search aria-hidden /><input autoFocus value={find} maxLength={80} onChange={(event) => setFind(event.target.value)} placeholder={tx({ ru: "Песня или исполнитель", en: "A song or an artist", kk: "Ән не орындаушы" })} aria-label={tx({ ru: "Песня или исполнитель", en: "A song or an artist", kk: "Ән не орындаушы" })} />
        <button type="button" className="press" aria-label={tx({ ru: "Закрыть поиск", en: "Close the search", kk: "Іздеуді жабу" })} onClick={() => setFind(null)}><X aria-hidden /></button></label>
      {find.trim() && all ? rows.length ? <div className="ls-list">{rows.map((song, at) => <SongRow key={`${song.src}:${rev}`} song={song} onPlay={() => play(rows, at)} side={tools(song)} />)}</div>
        : <p className="ls-note">{tx({ ru: "Такой песни нет", en: "No such song", kk: "Мұндай ән жоқ" })}</p> : null}
    </div> : null}
    {left ? <p className="ls-note" role="status">{tx({ ru: `Разбираю музыку: осталось ${left}`, en: `Sorting the music: ${left} left`, kk: `Музыканы реттеудемін: ${left} қалды` })}</p> : null}
    {data.lists?.length ? <><h4>{tx({ ru: "Плейлисты", en: "Playlists", kk: "Плейлисттер" })}</h4>
      <div className="ls-row" data-no-swipe>{data.lists.map((list) => { const card = <ListCard key={list.id} list={list} busy={busy === list.id} onPlay={() => void start(list.id, { list: list.id })} />; return onList ? <div key={list.id} className="ls-own">{card}<button type="button" className="press" aria-label={`Изменить или удалить плейлист: ${list.name}`} onClick={() => onList(list)}><Pencil aria-hidden /></button></div> : card; })}</div></> : null}
    {data.fresh?.length ? <><h4>{tx({ ru: "Новое на сайте", en: "New here", kk: "Сайттағы жаңалық" })}</h4>
      <div className="ls-list">{data.fresh.slice(0, 6).map((song, at) => <SongRow key={`${song.src}:${rev}`} song={song} onPlay={() => play(data.fresh!, at)} side={tools(song)} />)}</div></> : null}
    {data.total && !brief ? <button type="button" className="press ls-add ls-desk-open" aria-expanded={open} onClick={() => setOpen(!open)}><ListMusic aria-hidden />{open ? tx({ ru: "Свернуть треки", en: "Hide the tracks", kk: "Тректерді жию" }) : tx({ ru: `Все загруженные треки: ${data.total}`, en: `All uploaded tracks: ${data.total}`, kk: `Барлық жүктелген тректер: ${data.total}` })}</button> : null}
    {open && !brief ? all ? <div className="ls-list">{all.slice(0, 300).map((song, at) => <SongRow key={`${song.src}:${rev}`} song={song} onPlay={() => play(all, at)} side={tools(song)} />)}</div> : <LoaderMark className="py-6" /> : null}
    {data.artists.length && !brief ? <><h4>{tx({ ru: "Исполнители", en: "Artists", kk: "Орындаушылар" })}</h4>
      <div className="ls-row ls-people" data-no-swipe>{data.artists.map((row) => <button key={row.key} type="button" className="press ls-face" onClick={() => setArtist(row.name)}>
        <span className="ls-art"><UserRound aria-hidden />{row.image ? <img src={row.image} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span><b>{row.name}</b>{row.about || row.genres.length ? <span className="ls-about">{row.about || row.genres.join(", ")}</span> : null}<small>{tx({ ru: `Треков: ${row.count}`, en: `Tracks: ${row.count}`, kk: `Трек: ${row.count}` })}</small></button>)}</div></> : null}
    {data.mixes.length > 1 && !brief ? <><h4>{tx({ ru: "Собрано по жанрам", en: "Made by genre", kk: "Жанр бойынша" })}</h4>
      <div className="ls-genres">{data.mixes.filter((mix) => mix.id !== "day").map((mix) => <button key={mix.id} type="button" className="press" onClick={() => void start(mix.id, { mix: mix.id })}>{busy === mix.id ? <Spinner /> : <Play aria-hidden />}<b>{mix.name}</b><small>{mix.count}</small></button>)}</div></> : null}
    {data.albums.length && !brief ? <><h4>{tx({ ru: "Альбомы", en: "Albums", kk: "Альбомдар" })}</h4>
      <div className="ls-row" data-no-swipe>{data.albums.map((album) => <AlbumCard key={album.key} album={album} onPlay={() => void start(album.key, { album: album.key })} />)}</div></> : null}
    {artist ? <ArtistSheet name={artist} onClose={() => setArtist("")} /> : null}
    {sleep ? <HoldSheet title={tx({ ru: "Когда остановить музыку", en: "When to stop the music", kk: "Музыканы қашан тоқтату" })} onClose={() => setSleepOpen(false)}><div className="ls-sheet"><div className="ls-genres">
      {[15, 30, 45, 60].map((value) => <button key={value} type="button" className="press" onClick={() => { setSleep({ minutes: value }); setSleepOpen(false); toast(tx({ ru: `Музыка остановится через ${value} мин`, en: `The music stops in ${value} min`, kk: `Музыка ${value} минуттан кейін тоқтайды` })); }}><b>{value} {minutes}</b></button>)}
      <button type="button" className="press" onClick={() => { setSleep({ track: true }); setSleepOpen(false); }}><b>{tx({ ru: "После этого трека", en: "After this track", kk: "Осы тректен кейін" })}</b></button>
      {sleeping ? <button type="button" className="press" onClick={() => { setSleep(null); setSleepOpen(false); }}><b>{tx({ ru: "Выключить таймер", en: "Turn the timer off", kk: "Таймерді өшіру" })}</b></button> : null}
    </div></div></HoldSheet> : null}
  </section>;
}
