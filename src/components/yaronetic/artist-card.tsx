import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, ChevronRight, Disc3, Ellipsis, Heart, ListEnd, ListPlus, ListStart, Play, Share2, Shuffle, X } from "lucide-react";
import { toast } from "sonner";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { likeMusicArtist, musicArtist, type ArtistCard } from "@/lib/music/library";
import type { CardSong } from "@/lib/music/library.server";
import { playable } from "@/lib/music/list-core";
import { askPlaylist, toggleLike, useMusicLists } from "@/lib/music/lists-client";
import { addSongs, openAlbum } from "@/lib/player/store";
import { splitArtists } from "@/lib/music/artists";
import { txNow, useLang, useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { pushBackLayer } from "@/lib/app-back";
import "./artist-card.css";

const FIRST = 5;
const plural = (n: number, one: string, few: string, many: string) => { const form = new Intl.PluralRules("ru").select(n); return form === "one" ? one : form === "few" ? few : many; };
const short = (value: number, lang: string) => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(value);

export function ArtistLink({ name, className }: { name: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const clean = name.trim();
  if (!clean) return null;
  return (
    <>
      <button
        type="button"
        className={cn("inline px-0.5 text-left underline decoration-transparent underline-offset-2 hover:decoration-current", className)}
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          setOpen(true);
        }}
      >
        {clean}
      </button>
      {open ? <ArtistSheet name={clean} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function ArtistNames({ name, className }: { name: string; className?: string }) {
  const clean = name.replace(/\s+/g, " ").trim();
  const people = splitArtists(clean);
  const shown = people.length ? people : clean.length >= 2 ? [clean.slice(0, 80)] : [];
  if (!shown.length) return null;
  return (
    <span className="inline">
      {shown.map((person, index) => (
        <span key={`${person}:${index}`}>
          {index > 0 ? <span aria-hidden="true">{"\u00A0· "}</span> : null}
          <ArtistLink name={person} className={className} />
        </span>
      ))}
    </span>
  );
}

const clock = (total: number) => `${Math.floor(total / 60)}:${String(Math.floor(total % 60)).padStart(2, "0")}`;

export function ArtistSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const [row, setRow] = useState<ArtistCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [all, setAll] = useState(false);
  const [menu, setMenu] = useState<CardSong | null>(null);
  const [pull, setPull] = useState(0);
  const from = useRef(-1);

  useEffect(() => {
    let dead = false;
    void musicArtist({ data: { name, lang } }).then((next) => { if (!dead) setRow(next); })
      .catch((err: unknown) => { if (!dead) setError(err instanceof Error ? err.message : txNow({ ru: "Карточка не открылась", en: "The card did not open", kk: "Карточка ашылмады" })); });
    return () => { dead = true; };
  }, [name, lang]);

  const shut = useRef(onClose);
  shut.current = onClose;
  useEffect(() => pushBackLayer(() => shut.current()), []);
  useEffect(() => {
    if (menu) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, onClose]);

  const songs = row?.songs ?? [];
  const title = row?.title || name;
  const play = (at: number, mixed = false) => {
    const list = playable(songs);
    if (mixed) for (let i = list.length - 1; i > 0; i -= 1) { const k = Math.floor(Math.random() * (i + 1)); [list[i], list[k]] = [list[k]!, list[i]!]; }
    openAlbum(list, at);
    onClose();
  };
  const facts = row ? [
    row.fans >= 1_000 ? tx({ ru: `${short(row.fans, "ru")} слушателей`, en: `${short(row.fans, "en")} listeners`, kk: `${short(row.fans, "ru")} тыңдаушы` }) : row.fans > 0 ? tx({ ru: `${row.fans} ${plural(row.fans, "слушатель", "слушателя", "слушателей")}`, en: `${row.fans} listeners`, kk: `${row.fans} тыңдаушы` }) : "",
    row.albums > 0 ? tx({ ru: `${row.albums} ${plural(row.albums, "альбом", "альбома", "альбомов")}`, en: `${row.albums} ${row.albums === 1 ? "album" : "albums"}`, kk: `${row.albums} альбом` }) : "",
  ].filter(Boolean) : [];
  async function heart() {
    if (!row) return;
    const on = !row.liked;
    setRow({ ...row, liked: on });
    try { await likeMusicArtist({ data: { name, on } }); } catch { setRow((now) => now && { ...now, liked: !on }); toast.error(tx({ ru: "Не сохранилось. Попробуйте ещё раз", en: "Not saved. Try again", kk: "Сақталмады. Қайталап көріңіз" })); }
  }
  async function share() {
    const url = `${window.location.origin}/?place=play&view=listen&artist=${encodeURIComponent(title)}`;
    try { if (typeof navigator.share === "function") { await navigator.share({ title, text: title, url }); return; } }
    catch (reason) { if (reason instanceof DOMException && reason.name === "AbortError") return; }
    await navigator.clipboard.writeText(url).then(() => toast(tx({ ru: "Ссылка скопирована", en: "Link copied", kk: "Сілтеме көшірілді" })), () => toast(url));
  }
  const story = row?.text || row?.line || "";
  const long = story.length > 220;
  const source = !row?.url ? "" : row.url.includes("deezer.com") ? "Deezer" : row.url.includes("discogs.com") ? "Discogs" : tx({ ru: "Википедия", en: "Wikipedia", kk: "Уикипедия" });
  const sheet = (
    <div className="mz-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={name} onClick={onClose}>
      <div className="vv-sheet mz-card" style={pull ? { transform: `translateY(${pull}px)` } : undefined} data-pull={pull ? "" : undefined} onClick={(event) => event.stopPropagation()}>
        <button type="button" className="press mz-x" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose}><X aria-hidden /></button>
        <div className="mz-body">
          <header className="mz-hero" data-bare={row && !row.photo ? "" : undefined}>
            <div className="mz-pull" onPointerDown={(event) => { from.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
            onPointerMove={(event) => { if (from.current >= 0) setPull(Math.max(0, event.clientY - from.current)); }}
            onPointerUp={() => { from.current = -1; if (pull > 90) onClose(); else setPull(0); }} onPointerCancel={() => { from.current = -1; setPull(0); }}><i className="mz-grip" aria-hidden /></div>
            <span className="mz-photo"><span aria-hidden>{title.slice(0, 1).toUpperCase()}</span>
              {row?.photo ? <img src={row.photo} alt="" decoding="async" draggable={false} onError={(event) => event.currentTarget.remove()} /> : null}</span>
            <div className="mz-who">
              <h2>{title}</h2>
              {facts.length ? <p className="mz-facts">{facts.map((fact, at) => <span key={fact}>{fact}{at < facts.length - 1 ? <i aria-hidden>·</i> : null}</span>)}</p> : null}
            </div>
          </header>
          {row?.agent ? <p className="mz-agent"><b>{tx({ ru: "Иностранный агент", en: "Foreign agent", kk: "Шетелдік агент" })}</b><span>{tx({ ru: "В реестре Минюста России", en: "In the register of the Russian Ministry of Justice", kk: "Ресей Әділет министрлігінің тізілімінде" })}</span></p> : null}
          {row?.genres.length ? <ul className="mz-genres">{row.genres.slice(0, 4).map((genre) => <li key={genre}>{genre}</li>)}</ul> : null}
          {error ? <p className="mt-3 text-sm text-danger"><FriendlyErrorText error={error} /></p> : null}
          {!error && !row ? <PageLoader compact /> : null}
          {row ? <div className="mz-play">
            <button type="button" className="press mz-main" disabled={!songs.length} onClick={() => play(0)}><Play className="fill-current" aria-hidden />{tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}</button>
            <button type="button" className="press mz-round" disabled={songs.length < 2} aria-label={tx({ ru: "Вперемешку", en: "Shuffle", kk: "Араластыру" })} onClick={() => play(0, true)}><Shuffle aria-hidden /></button>
            <button type="button" className="press mz-round" aria-pressed={row.liked} aria-label={tx({ ru: "Любимый исполнитель", en: "Favourite artist", kk: "Сүйікті орындаушы" })} onClick={() => void heart()}><Heart className={row.liked ? "fill-current" : undefined} aria-hidden /></button>
            <button type="button" className="press mz-round" aria-label={tx({ ru: "Поделиться", en: "Share", kk: "Бөлісу" })} onClick={() => void share()}><Share2 aria-hidden /></button>
          </div> : null}
          {songs.length ? <section className="mz-tracks">
            <header><h3>{tx({ ru: "Популярные треки", en: "Popular tracks", kk: "Танымал тректер" })}</h3>{songs.length > FIRST ? <button type="button" className="press" aria-expanded={all} onClick={() => setAll(!all)}>{all ? tx({ ru: "Свернуть", en: "Less", kk: "Жию" }) : tx({ ru: "Все", en: "All", kk: "Барлығы" })}<ChevronRight aria-hidden /></button> : null}</header>
            <ol>{songs.slice(0, all ? 300 : FIRST).map((song, at) => <Track key={song.src} song={song} at={at} artist={title} photo={row?.photo ?? ""} onPlay={() => play(at)} onMenu={() => setMenu(song)} />)}</ol>
          </section> : null}
          {story ? <section className="mz-panel">
            <h3>{tx({ ru: "Об исполнителе", en: "About the artist", kk: "Орындаушы туралы" })}</h3>
            <p className="mz-about" data-long={long && !whole ? "" : undefined}>{story}</p>
            {long || source ? <p className="mz-more">
              {long ? <button type="button" className="press" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? tx({ ru: "Свернуть", en: "Less", kk: "Жию" }) : tx({ ru: "Читать дальше", en: "Read more", kk: "Толығырақ" })}</button> : null}
              {source ? <a className="press" href={row!.url} target="_blank" rel="noreferrer">{source}<ArrowUpRight aria-hidden /></a> : null}
            </p> : null}
          </section> : null}
        </div>
      </div>
      {menu ? <SongMenu song={menu} onClose={() => setMenu(null)} onLeave={onClose} /> : null}
    </div>
  );
  if (typeof document === "undefined") return sheet;
  return createPortal(sheet, document.body);
}

/** What can be done with one song of the card. It lies over the card. */
function SongMenu({ song, onClose, onLeave }: { song: CardSong; onClose: () => void; /** The list of playlists opens instead of the card. */ onLeave: () => void }) {
  const tx = useTx();
  const { liked } = useMusicLists();
  const first = useRef<HTMLButtonElement>(null);
  const shut = useRef(onClose);
  shut.current = onClose;
  useEffect(() => { first.current?.focus(); const key = (event: KeyboardEvent) => { if (event.key === "Escape") shut.current(); }; window.addEventListener("keydown", key); const back = pushBackLayer(() => shut.current()); return () => { window.removeEventListener("keydown", key); back(); }; }, []);
  const on = liked.has(song.src);
  const put = (where: "next" | "end") => { if (addSongs(playable([song]), where)) toast(where === "next" ? tx({ ru: "Сыграет следующим", en: "Plays next", kk: "Келесі болып ойнайды" }) : tx({ ru: "Добавлено в очередь", en: "Added to the queue", kk: "Кезекке қосылды" })); };
  const rows: [typeof Heart, string, () => void][] = [
    [ListStart, tx({ ru: "Играть следующим", en: "Play next", kk: "Келесі ойнату" }), () => put("next")],
    [ListEnd, tx({ ru: "В конец очереди", en: "Add to the queue", kk: "Кезек соңына" }), () => put("end")],
    [Heart, on ? tx({ ru: "Убрать из любимого", en: "Remove from liked", kk: "Таңдаулыдан алу" }) : tx({ ru: "В любимое", en: "Like", kk: "Таңдаулыға" }), () => { toggleLike(song).catch(() => toast.error(tx({ ru: "Не получилось сохранить", en: "Could not save", kk: "Сақталмады" }))); }],
    [ListPlus, tx({ ru: "В плейлист", en: "Add to a playlist", kk: "Плейлистке" }), () => { askPlaylist([song]); onLeave(); }],
  ];
  return <div className="mz-over" onClick={(event) => { event.stopPropagation(); onClose(); }}>
    <div className="vv-sheet mz-menu" role="menu" aria-label={song.title || song.file} onClick={(event) => event.stopPropagation()}>
      <p>{song.title || song.file}</p>
      {rows.map(([Icon, label, act], at) => <button key={label} ref={at ? undefined : first} type="button" role="menuitem" className="press" onClick={() => { act(); onClose(); }}><Icon aria-hidden />{label}</button>)}
    </div>
  </div>;
}

/** The cover comes from the file itself; without one the face of the musician stands there. */
function Track({ song, at, artist, photo, onPlay, onMenu }: { song: CardSong; at: number; artist: string; photo: string; onPlay: () => void; onMenu: () => void }) {
  const tx = useTx();
  const { row, info } = useTrackInfo(song.src, song.file, song.art, song.spare);
  const cover = info?.cover || photo;
  const name = song.title || song.file;
  return <li><button ref={(node) => { row.current = node; }} type="button" className="press mz-row" onClick={onPlay}>
    <span className="mz-at" aria-hidden>{at + 1}</span>
    <span className="mz-art"><Disc3 aria-hidden />{cover ? <img src={cover} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span>
    <span className="mz-song"><b>{name}</b><small>{[song.album || song.artist || artist, song.year].filter(Boolean).join(" · ")}</small></span>{song.seconds ? <span className="mz-time">{clock(song.seconds)}</span> : null}
  </button><button type="button" className="press mz-dots" aria-haspopup="menu" aria-label={`${tx({ ru: "Действия", en: "Actions", kk: "Әрекеттер" })}: ${name}`} onClick={onMenu}><Ellipsis aria-hidden /></button></li>;
}
