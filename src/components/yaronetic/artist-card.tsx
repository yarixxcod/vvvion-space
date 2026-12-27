import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Disc3, Heart, Play, Shuffle } from "lucide-react";
import { toast } from "sonner";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { likeMusicArtist, musicArtist, type ArtistCard } from "@/lib/music/library";
import type { ListSong } from "@/lib/music/list-core";
import { openAlbum } from "@/lib/player/store";
import { splitArtists } from "@/lib/music/artists";
import { useTx } from "@/lib/lang";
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

export function ArtistSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const tx = useTx();
  const [row, setRow] = useState<ArtistCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [all, setAll] = useState(false);
  const from = useRef(0);

  useEffect(() => {
    let dead = false;
    void musicArtist({ data: name })
      .then((next) => {
        if (!dead) setRow(next);
      })
      .catch((err: unknown) => {
        if (!dead) setError(err instanceof Error ? err.message : tx({ ru: "Карточка не открылась", en: "The card did not open", kk: "Карточка ашылмады" }));
      });
    return () => {
      dead = true;
    };
  }, [name, tx]);

  const shut = useRef(onClose);
  shut.current = onClose;
  useEffect(() => pushBackLayer(() => shut.current()), []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const songs = row?.songs ?? [];
  const play = (at: number, mixed = false) => {
    const list = songs.map((song) => ({ src: song.src, name: song.file }));
    if (mixed) for (let i = list.length - 1; i > 0; i -= 1) { const k = Math.floor(Math.random() * (i + 1)); [list[i], list[k]] = [list[k]!, list[i]!]; }
    openAlbum(list, at);
    onClose();
  };
  const facts = row ? [
    row.fans >= 1_000 ? tx({ ru: `${short(row.fans, "ru")} слушателей`, en: `${short(row.fans, "en")} listeners`, kk: `${short(row.fans, "ru")} тыңдаушы` }) : "",
    row.albums > 1 ? tx({ ru: `${row.albums} ${plural(row.albums, "альбом", "альбома", "альбомов")}`, en: `${row.albums} albums`, kk: `${row.albums} альбом` }) : "",
  ].filter(Boolean) : [];
  async function heart() {
    if (!row) return;
    const on = !row.liked;
    setRow({ ...row, liked: on });
    try { await likeMusicArtist({ data: { name, on } }); } catch { setRow((now) => now && { ...now, liked: !on }); toast.error(tx({ ru: "Не сохранилось. Попробуйте ещё раз", en: "Not saved. Try again", kk: "Сақталмады. Қайталап көріңіз" })); }
  }
  const long = (row?.text.length ?? 0) > 260;
  const source = row?.url.includes("deezer.com") ? "Deezer" : tx({ ru: "Википедия", en: "Wikipedia", kk: "Уикипедия" });
  const ours = songs.length - (row?.mine ?? 0);
  const more = ours > FIRST || songs.length - ours > FIRST;
  const sheet = (
    <div className="mz-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={name} onClick={onClose}>
      <div className="vv-sheet mz-card" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mz-grip" aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })} onClick={onClose} onPointerDown={(event) => { from.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
          onPointerUp={(event) => { if (event.clientY - from.current > 40) onClose(); }}><i aria-hidden /></button>
        <div className="mz-top">
          <span className="mz-photo"><span aria-hidden>{(row?.title || name).slice(0, 1).toUpperCase()}</span>
            {row?.photo ? <img src={row.photo} alt="" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span>
          <div className="mz-who">
            <h2>{row?.title || name}</h2>
            {facts.length ? <p className="mz-facts">{facts.map((fact, at) => <span key={fact}>{fact}{at < facts.length - 1 ? <i aria-hidden>•</i> : null}</span>)}</p> : null}
            {row?.genres.length ? <ul className="mz-genres">{row.genres.slice(0, 3).map((genre) => <li key={genre}>{genre}</li>)}</ul> : null}
          </div>
        </div>
        {row ? <div className="mz-play">
          <button type="button" className="press mz-main" disabled={!songs.length} onClick={() => play(0)}><Play className="fill-current" aria-hidden />{tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}</button>
          <button type="button" className="press mz-round" disabled={songs.length < 2} aria-label={tx({ ru: "Вперемешку", en: "Shuffle", kk: "Араластыру" })} onClick={() => play(0, true)}><Shuffle aria-hidden /></button>
          <button type="button" className="press mz-round" aria-pressed={row.liked} aria-label={tx({ ru: "Любимый исполнитель", en: "Favourite artist", kk: "Сүйікті орындаушы" })} onClick={() => void heart()}><Heart className={row.liked ? "fill-current" : undefined} aria-hidden /></button>
        </div> : null}
        {error ? <p className="mt-3 text-sm text-danger"><FriendlyErrorText error={error} /></p> : null}
        {!error && !row ? <PageLoader compact /> : null}
        {row ? <section className="mz-panel">
          <h3>{tx({ ru: "Об исполнителе", en: "About the artist", kk: "Орындаушы туралы" })}</h3>
          <p className="mz-about" data-long={long && !whole ? "" : undefined}>{row.text || tx({ ru: "Описания пока нет.", en: "No description yet.", kk: "Әзірге сипаттама жоқ." })}</p>
          {long || row.url ? <p className="mz-more">
            {long ? <button type="button" className="press" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? tx({ ru: "Свернуть", en: "Less", kk: "Жию" }) : tx({ ru: "Читать дальше", en: "Read more", kk: "Толығырақ" })}</button> : null}
            {row.url ? <a className="press" href={row.url} target="_blank" rel="noreferrer">{source}<ArrowUpRight aria-hidden /></a> : null}
          </p> : null}
        </section> : null}
        {songs.length ? <section className="mz-tracks">
          <header><h3>{tx({ ru: "Треки", en: "Tracks", kk: "Тректер" })}</h3>{more ? <button type="button" className="press" aria-expanded={all} onClick={() => setAll(!all)}>{all ? tx({ ru: "Свернуть", en: "Less", kk: "Жию" }) : tx({ ru: "Все", en: "All", kk: "Барлығы" })}</button> : null}</header>
          {([[0, ours], [ours, songs.length]] as const).map(([from, to]) => {
            const part = songs.slice(from, Math.min(to, from + (all ? 300 : FIRST)));
            return part.length ? <div key={from ? "mine" : "site"}>
              {row?.mine ? <p className="mz-source">{from < ours ? tx({ ru: "Музыка VVVion", en: "VVVion music", kk: "VVVion музыкасы" }) : tx({ ru: "Моя музыка", en: "My music", kk: "Менің музыкам" })}</p> : null}
              <ol>{part.map((song, at) => <Track key={song.src} song={song} at={from + at} artist={row?.title || name} photo={row?.photo ?? ""} onPlay={() => play(from + at)} />)}</ol>
            </div> : null;
          })}
        </section> : row ? <p className="mz-about">{tx({ ru: "Его песен здесь пока нет.", en: "None of the songs are here yet.", kk: "Әндері әзірге жоқ." })}</p> : null}
      </div>
    </div>
  );
  if (typeof document === "undefined") return sheet;
  return createPortal(sheet, document.body);
}

/** The cover comes from the file itself; without one the face of the musician stands there. */
function Track({ song, at, artist, photo, onPlay }: { song: ListSong; at: number; artist: string; photo: string; onPlay: () => void }) {
  const { row, info } = useTrackInfo(song.src, song.file);
  const cover = info?.cover || photo;
  return <li><button ref={(node) => { row.current = node; }} type="button" className="press" onClick={onPlay}>
    <span className="mz-at" aria-hidden>{at + 1}</span>
    <span className="mz-art"><Disc3 aria-hidden />{cover ? <img src={cover} alt="" loading="lazy" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}</span>
    <span className="mz-song"><b>{song.title || song.file}</b><small>{song.artist || artist}</small></span><Play className="fill-current" aria-hidden />
  </button></li>;
}
