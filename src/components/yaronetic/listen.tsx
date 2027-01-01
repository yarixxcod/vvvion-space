import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { HardDrive, Headphones, Pause, Play, Plus, Podcast, Radio, Search, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { MusicDesk } from "@/components/yaronetic/music-desk";
import { ArtistSheet } from "@/components/yaronetic/artist-card";
import { DjCard, ListFace, RecentSongs, WaveCard } from "@/components/yaronetic/listen-home";
import { ListenLibrary } from "@/components/yaronetic/listen-library";
import { OnlineMusic } from "@/components/yaronetic/online-music";
import { MusicChart } from "@/components/yaronetic/music-chart";
import { LoaderMark, PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { Spinner } from "@/components/yaronetic/spinner";
import { useLang, useTx } from "@/lib/lang";
import { loadMusicLists, useMusicLists } from "@/lib/music/lists-client";
import type { Catalog, CatalogList } from "@/lib/music/catalog";
import { musicListSongs } from "@/lib/music/lists";
import { yandexHome, type YandexShelf } from "@/lib/music/yandex";
import { playable, type MusicList } from "@/lib/music/list-core";
import { EMPTY_DECK, openAlbum, readDeck, seekTo, setMode, subscribeDeck, togglePlay, type Song } from "@/lib/player/store";
import { addPodcast, digestEpisode, dropPodcast, listEpisodes, myPodcasts, searchPodcasts } from "@/lib/podcasts/podcasts";
import type { EpisodeRow, FoundPodcast, PodcastRow } from "@/lib/podcasts/podcast-core";
import { isLive, STATIONS, stationCover, type Station } from "@/lib/radio/stations";
import { uiLocale } from "@/lib/ui-format";

type Shelf = { podcasts: PodcastRow[]; episodes: EpisodeRow[] };
const srcOf = (episode: EpisodeRow) => `/api/podcast/${episode.id}`;
const art = (url: string) => (url ? `/api/link-preview?image=${encodeURIComponent(url)}` : "");
const songOf = (episode: EpisodeRow): Song => ({ src: srcOf(episode), name: `${episode.title}.mp3`, title: episode.title, artist: episode.podcast, cover: art(episode.image) || null });
const said = (error: unknown, other: string) => toast.error(error instanceof Error && error.message ? error.message : other);
const clock = (total: number) => { const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = String(Math.floor(total % 60)).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };

function Art({ image, icon: Icon = Podcast }: { image?: string; icon?: typeof Podcast }) {
  const [bad, setBad] = useState(false);
  return <span className="ls-art"><Icon aria-hidden />{image && !bad ? <img src={art(image)} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} /> : null}</span>;
}

/** Music from the person's playlists and podcasts by their feeds, in the one player of the site. */
export function Listen() {
  const tx = useTx();
  const lang = useLang();
  const music = useMusicLists();
  const deck = useSyncExternalStore(subscribeDeck, readDeck, () => EMPTY_DECK);
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [failed, setFailed] = useState(false);
  const [part, setPart] = useState<"all" | "online" | "radio" | "music" | "mine" | "podcasts">("all");
  const [catalog, setCatalog] = useState<(Catalog & { admin: boolean }) | null>(null);
  const [desk, setDesk] = useState<CatalogList | boolean>(false);
  const [rev, setRev] = useState(0);
  const [adding, setAdding] = useState(false);
  const [podcast, setPodcast] = useState<PodcastRow | null>(null);
  const [about, setAbout] = useState<EpisodeRow | null>(null);
  // Only the person who has connected it gets an answer here.
  const [online, setOnline] = useState<YandexShelf | null>(null);
  useEffect(() => { let gone = false; yandexHome().then((next) => { if (!gone && next.on) setOnline(next); }, () => undefined); return () => { gone = true; }; }, []);
  const load = useCallback(() => { setFailed(false); myPodcasts().then(setShelf, () => setFailed(true)); }, []);
  useEffect(() => { load(); void loadMusicLists(); }, [load]);
  // A shared link to a musician opens the card once.
  const [singer, setSinger] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href), name = url.searchParams.get("artist");
    if (!name) return;
    setSinger(name.slice(0, 120));
    url.searchParams.delete("artist");
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const day = useMemo(() => new Intl.DateTimeFormat(uiLocale(lang), { day: "numeric", month: "short" }), [lang]);
  const lists = music.lists.filter((list) => list.count > 0);
  async function playList(list: MusicList) {
    try { openAlbum(playable(await musicListSongs({ data: { id: list.id } }))); }
    catch (error) { said(error, tx({ ru: "Плейлист не открылся", en: "The playlist did not open", kk: "Плейлист ашылмады" })); }
  }
  const nameOf = (list: MusicList) => (list.kind === "liked" ? tx({ ru: "Любимое", en: "Liked", kk: "Таңдаулы" }) : list.name);

  function play(rows: EpisodeRow[], episode: EpisodeRow, at = 0) {
    if (deck.track?.src === srcOf(episode)) { if (at) { seekTo(at); if (!deck.playing) togglePlay(); } else togglePlay(); return; }
    openAlbum(rows.map(songOf), rows.indexOf(episode), at);
    setMode("mini");
  }
  const words = lang === "en" ? "en" : lang === "kk" ? "kk" : "ru";
  function tune(station: Station) {
    if (deck.track?.src === station.streams[0]) { togglePlay(); return; }
    openAlbum(STATIONS.map((item) => ({ src: item.streams[0]!, name: item.name, title: item.name, artist: item.about[words], cover: stationCover(item) })), STATIONS.indexOf(station));
    setMode("mini");
  }
  const onAir = deck.track && isLive(deck.track.src) ? deck.track.src : "";
  const episodeRow = (rows: EpisodeRow[]) => (episode: EpisodeRow) => {
    const on = deck.track?.src === srcOf(episode);
    return <div key={episode.id} className="ls-ep">
      <button type="button" className="press" onClick={() => play(rows, episode)} aria-label={`${on && deck.playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}: ${episode.title}`}>
        <Art image={episode.image} icon={on && deck.playing ? Pause : Play} />
        <span><b>{episode.title}</b><small>{[episode.podcast, day.format(new Date(episode.at)), episode.seconds ? clock(episode.seconds) : ""].filter(Boolean).join(" · ")}</small></span>
      </button>
      <button type="button" className="press ls-round" onClick={() => setAbout(episode)} aria-label={tx({ ru: `О выпуске «${episode.title}»`, en: `About “${episode.title}”`, kk: `«${episode.title}» туралы` })}><Sparkles aria-hidden /></button>
      {on ? <span className="ls-round" aria-hidden>{deck.waiting ? <Spinner /> : deck.playing ? <Pause /> : <Play />}</span> : null}
    </div>;
  };

  if (!shelf && !failed) return <PageLoader fill />;
  const nothing = part === "all" && !lists.length && !shelf?.podcasts.length;
  return (
    <div className="h-full overflow-y-auto px-4 pt-3 pb-10">
      {singer ? <ArtistSheet name={singer} onClose={() => setSinger("")} /> : null}
      <div className="ls">
        <div className="ls-head">
          <div><h3>{tx({ ru: "Слушальня", en: "Audio", kk: "Аудио" })}</h3><p>{tx({ ru: "Радио, музыка и подкасты", en: "Radio, music and podcasts", kk: "Радио, музыка және подкасттар" })}</p></div>
          <button type="button" className="press ls-add" onClick={() => setAdding(true)}><Plus aria-hidden />{tx({ ru: "Подкаст", en: "Podcast", kk: "Подкаст" })}</button>
        </div>
        {<div className="lz-chips" style={{ margin: 0 }} role="group" aria-label={tx({ ru: "Что показать", en: "What to show", kk: "Не көрсету" })}>
          {([["all", tx({ ru: "Всё", en: "All", kk: "Бәрі" })], ...(online ? [["online", tx({ ru: "Музыка", en: "Music", kk: "Музыка" })] as const] : []), ["radio", tx({ ru: "Радио", en: "Radio", kk: "Радио" })], ...(catalog?.total || catalog?.admin ? [["music", tx({ ru: "Музыка VVVion", en: "VVVion music", kk: "VVVion музыкасы" })] as const] : []), ["mine", tx({ ru: "Моя музыка", en: "My music", kk: "Менің музыкам" })], ...(shelf?.podcasts.length ? [["podcasts", tx({ ru: "Подкасты", en: "Podcasts", kk: "Подкасттар" })] as const] : [])] as const).map(([id, label]) =>
            <button key={id} type="button" className="press" aria-pressed={part === id} onClick={() => setPart(id)}>{label}</button>)}
        </div>}
        {part === "all" || part === "mine" ? <WaveCard deck={deck} /> : null}
        {part === "all" || part === "mine" || part === "music" ? <DjCard /> : null}
        {part === "all" ? <RecentSongs deck={deck} /> : null}
        {online && (part === "all" || part === "online") ? <OnlineMusic deck={deck} shelf={online} /> : null}
        {part === "all" || part === "radio" ? <section className="ls-radio" aria-label={tx({ ru: "Радио", en: "Radio", kk: "Радио" })}>
          <h4>{tx({ ru: "Прямой эфир", en: "On air", kk: "Тікелей эфир" })}</h4>
          <div className={part === "radio" ? "ls-grid" : "ls-row"} data-no-swipe={part === "radio" ? undefined : ""}>{STATIONS.map((station) => {
            const on = onAir === station.streams[0];
            return <button key={station.id} type="button" className="press ls-card ls-station" aria-pressed={on} onClick={() => tune(station)}
              aria-label={`${on && deck.playing ? tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" }) : tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}: ${station.name}, ${station.about[words]}`}>
              <span className="ls-art" style={{ backgroundImage: `linear-gradient(145deg, ${station.tint[0]}, ${station.tint[1]})` }}><em aria-hidden>{station.mark}</em>
                <i aria-hidden>{on && deck.waiting ? <Spinner /> : on && deck.playing ? <span className="ls-wave"><s /><s /><s /></span> : on ? <Play /> : <Radio />}</i></span>
              <b>{station.name}</b><small>{station.about[words]}</small></button>;
          })}</div>
          {deck.trouble && onAir ? <p className="ls-note" role="alert">{tx({ ru: "Станция сейчас не отвечает. Попробуйте другую.", en: "The station does not answer now. Try another.", kk: "Станция қазір жауап бермейді. Басқасын таңдаңыз." })}</p> : null}
        </section> : null}
        <div hidden={part !== "music" && (part !== "all" || online !== null)} className="ls-part">
          <MusicChart deck={deck} />
          {catalog?.admin ? <button type="button" className="press ls-add ls-desk-open" onClick={() => setDesk(true)}><SlidersHorizontal aria-hidden />{tx({ ru: "Музыка VVVion: загрузить и собрать", en: "VVVion music: upload and arrange", kk: "VVVion музыкасы: жүктеу және құрастыру" })}</button> : null}
          <ListenLibrary deck={deck} source="site" title={tx({ ru: "Музыка VVVion", en: "VVVion music", kk: "VVVion музыкасы" })} rev={rev} onList={catalog?.admin ? setDesk : undefined} onEdited={catalog?.admin ? () => setRev((now) => now + 1) : undefined} onReady={setCatalog} />
        </div>
        {part === "all" && online ? <button type="button" className="press ls-add ls-desk-open" onClick={() => setPart("mine")}><HardDrive aria-hidden />{tx({ ru: "Моя музыка с дисков", en: "My music from the disks", kk: "Дискілердегі менің музыкам" })}</button> : null}
        {part === "mine" || (part === "all" && catalog && !online) ? <ListenLibrary deck={deck} source="mine" quiet={part === "all" && Boolean(catalog?.total)} title={tx({ ru: "Моя музыка с дисков", en: "My music from the disks", kk: "Дискілердегі менің музыкам" })} /> : null}
        {failed ? <SectionUnavailable retry={load} /> : null}
        {nothing && !failed && catalog?.total ? <div className="ls-empty">
          <Headphones className="size-7 text-accent" aria-hidden /><strong>{tx({ ru: "Своё сюда", en: "Add your own", kk: "Өзіңіздікін қосыңыз" })}</strong>
          <p>{tx({ ru: "Добавьте подкаст по названию или ссылке RSS. Музыка появится, когда вы отметите трек сердцем или соберёте плейлист в плеере.", en: "Add a podcast by name or RSS link. Music appears once you like a track or make a playlist in the player.", kk: "Подкастты атауымен не RSS сілтемесімен қосыңыз. Плеерде тректі ұнатсаңыз не плейлист құрсаңыз, музыка осында шығады." })}</p>
          <button type="button" className="press ls-main" onClick={() => setAdding(true)}><Plus aria-hidden />{tx({ ru: "Найти подкаст", en: "Find a podcast", kk: "Подкаст табу" })}</button>
        </div> : null}
        {lists.length && (part === "all" || part === "mine") ? <>
          <h4>{tx({ ru: "Мои плейлисты", en: "My playlists", kk: "Плейлистерім" })}</h4>
          <div className="ls-row" data-no-swipe>{lists.map((list) => <button key={list.id} type="button" className="press ls-card" onClick={() => void playList(list)}>
            <span className="ls-art"><ListFace list={list} /></span><b>{nameOf(list)}</b><small>{tx({ ru: `Треков: ${list.count}`, en: `Tracks: ${list.count}`, kk: `Трек: ${list.count}` })}</small></button>)}</div>
        </> : null}
        {shelf?.podcasts.length && (part === "all" || part === "podcasts") ? <>
          <h4>{tx({ ru: "Мои подкасты", en: "My podcasts", kk: "Подкасттарым" })}</h4>
          <div className="ls-row" data-no-swipe>{shelf.podcasts.map((row) => <button key={row.id} type="button" className="press ls-card" onClick={() => setPodcast(row)}>
            <Art image={row.image} /><b>{row.title}</b><small>{tx({ ru: `Выпусков: ${row.episodes}`, en: `Episodes: ${row.episodes}`, kk: `Шығарылым: ${row.episodes}` })}</small></button>)}</div>
          <h4>{tx({ ru: "Новые выпуски", en: "New episodes", kk: "Жаңа шығарылымдар" })}</h4>
          <div className="ls-list">{shelf.episodes.map(episodeRow(shelf.episodes))}</div>
        </> : null}
      </div>
      {desk ? <MusicDesk list={typeof desk === "object" ? desk : undefined} onClose={() => setDesk(false)} onChanged={() => setRev((now) => now + 1)} /> : null}
      {adding ? <AddPodcast onClose={() => setAdding(false)} onShelf={setShelf} /> : null}
      {podcast ? <PodcastSheet podcast={podcast} row={episodeRow} onClose={() => setPodcast(null)} onShelf={setShelf} /> : null}
      {about ? <EpisodeSheet episode={about} onClose={() => setAbout(null)} onPlay={(at) => { play([about], about, at); setAbout(null); }} /> : null}
    </div>
  );
}

function AddPodcast({ onClose, onShelf }: { onClose: () => void; onShelf: (shelf: Shelf) => void }) {
  const tx = useTx();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [found, setFound] = useState<FoundPodcast[] | null>(null);
  const isLink = /^https?:\/\/|^[\w-]+(\.[\w-]+)+\/\S/i.test(text.trim());
  async function add(feed: string) {
    setBusy(feed);
    try { onShelf(await addPodcast({ data: feed })); toast(tx({ ru: "Подкаст добавлен", en: "Podcast added", kk: "Подкаст қосылды" })); onClose(); }
    catch (error) { said(error, tx({ ru: "Подкаст не добавился", en: "The podcast was not added", kk: "Подкаст қосылмады" })); setBusy(""); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    if (isLink) { await add(text.trim()); return; }
    setBusy("search");
    try { setFound(await searchPodcasts({ data: text })); } catch { toast.error(tx({ ru: "Каталог подкастов не ответил. Вставьте ссылку на RSS.", en: "The podcast catalogue did not answer. Paste an RSS link.", kk: "Подкаст каталогы жауап бермеді. RSS сілтемесін қойыңыз." })); }
    setBusy("");
  }
  return <HoldSheet title={tx({ ru: "Новый подкаст", en: "New podcast", kk: "Жаңа подкаст" })} onClose={onClose}>
    <div className="ls-sheet">
      <form onSubmit={(event) => void submit(event)}>
        <input value={text} maxLength={1_500} autoFocus onChange={(event) => setText(event.target.value)} aria-label={tx({ ru: "Название или ссылка RSS", en: "Name or RSS link", kk: "Атауы не RSS сілтемесі" })} placeholder={tx({ ru: "Название или ссылка RSS", en: "Name or RSS link", kk: "Атауы не RSS сілтемесі" })} />
        <button type="submit" className="press ls-main" disabled={!text.trim() || Boolean(busy)}>{busy ? <Spinner /> : isLink ? <Plus aria-hidden /> : <Search aria-hidden />}{isLink ? tx({ ru: "Добавить", en: "Add", kk: "Қосу" }) : tx({ ru: "Найти", en: "Find", kk: "Табу" })}</button>
      </form>
      {found?.length === 0 ? <p className="ls-note">{tx({ ru: "Ничего не нашлось. Попробуйте другое название или ссылку RSS.", en: "Nothing found. Try another name or an RSS link.", kk: "Ештеңе табылмады. Басқа атау не RSS сілтемесін қолданып көріңіз." })}</p> : null}
      {found?.length ? <div className="ls-list">{found.map((row) => <div key={row.feed} className="ls-ep">
        <button type="button" className="press" disabled={Boolean(busy)} onClick={() => void add(row.feed)}><Art image={row.image} /><span><b>{row.title}</b><small>{row.author}</small></span></button>
        <span className="ls-round" aria-hidden>{busy === row.feed ? <Spinner /> : <Plus />}</span>
      </div>)}</div> : null}
    </div>
  </HoldSheet>;
}

function PodcastSheet({ podcast, row, onClose, onShelf }: { podcast: PodcastRow; row: (rows: EpisodeRow[]) => (episode: EpisodeRow) => ReactNode; onClose: () => void; onShelf: (shelf: Shelf) => void }) {
  const tx = useTx();
  const [rows, setRows] = useState<EpisodeRow[] | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => { let gone = false; listEpisodes({ data: podcast.id }).then((next) => { if (!gone) setRows(next); }, () => { if (!gone) setRows([]); }); return () => { gone = true; }; }, [podcast.id]);
  async function drop() {
    if (!sure) { setSure(true); return; }
    try { onShelf(await dropPodcast({ data: podcast.id })); onClose(); } catch (error) { said(error, tx({ ru: "Не получилось", en: "That did not work", kk: "Болмады" })); }
  }
  return <HoldSheet title={podcast.author || tx({ ru: "Подкаст", en: "Podcast", kk: "Подкаст" })} onClose={onClose}>
    <div className="ls-sheet">
      <h2>{podcast.title}</h2>
      {rows === null ? <LoaderMark className="py-6" /> : <div className="ls-list">{rows.map(row(rows))}</div>}
      <button type="button" className="press flex min-h-11 items-center justify-center gap-2 text-sm text-danger" onClick={() => void drop()}><Trash2 className="size-4" aria-hidden />{sure ? tx({ ru: "Нажмите ещё раз, чтобы отписаться", en: "Tap again to unsubscribe", kk: "Жазылымнан шығу үшін тағы басыңыз" }) : tx({ ru: "Отписаться", en: "Unsubscribe", kk: "Жазылымнан шығу" })}</button>
    </div>
  </HoldSheet>;
}

function EpisodeSheet({ episode, onClose, onPlay }: { episode: EpisodeRow; onClose: () => void; onPlay: (at: number) => void }) {
  const tx = useTx();
  const lang = useLang();
  const [digest, setDigest] = useState(episode.digest);
  const [busy, setBusy] = useState(false);
  async function ask() {
    setBusy(true);
    try { setDigest((await digestEpisode({ data: { id: episode.id, lang } })).text); } catch (error) { said(error, tx({ ru: "Выжимка не получилась", en: "The digest did not work", kk: "Түйін шықпады" })); }
    setBusy(false);
  }
  return <HoldSheet title={episode.podcast} onClose={onClose}>
    <div className="ls-sheet">
      <h2>{episode.title}</h2>
      <button type="button" className="press ls-main" onClick={() => onPlay(0)}><Play aria-hidden />{tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}{episode.seconds ? ` · ${clock(episode.seconds)}` : ""}</button>
      {digest ? <><p className="ls-text">{digest.replace(/^- /gm, "• ").replace(/\*\*/g, "")}</p><p className="ls-note">{tx({ ru: "Выжимка ИИ по описанию автора, не по записи.", en: "AI digest of the author’s notes, not of the recording.", kk: "ЖИ түйіні автор сипаттамасынан жасалды, жазбадан емес." })}</p></>
        : <button type="button" className="press ls-add" style={{ justifyContent: "center" }} disabled={busy} onClick={() => void ask()}>{busy ? <Spinner /> : <Sparkles aria-hidden />}{busy ? tx({ ru: "Читаю описание…", en: "Reading the notes…", kk: "Сипаттаманы оқудамын…" }) : tx({ ru: "Выжимка ИИ", en: "AI digest", kk: "ЖИ түйіні" })}</button>}
      {episode.chapters.length ? <div className="ls-mark">{episode.chapters.map((mark) => <button key={mark.at} type="button" className="press" onClick={() => onPlay(mark.at)}><span>{clock(mark.at)}</span>{mark.title}</button>)}</div> : null}
      {episode.notes && !episode.chapters.length ? <p className="ls-text text-muted">{episode.notes.slice(0, 700)}</p> : null}
    </div>
  </HoldSheet>;
}
