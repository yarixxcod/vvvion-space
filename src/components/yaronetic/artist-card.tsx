import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Play, Shuffle } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { musicArtist, type ArtistCard } from "@/lib/music/library";
import { openAlbum } from "@/lib/player/store";
import { splitArtists } from "@/lib/music/artists";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";
import "./artist-card.css";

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
    row.albums > 1 ? tx({ ru: `Альбомов: ${row.albums}`, en: `${row.albums} albums`, kk: `Альбом: ${row.albums}` }) : "",
  ].filter(Boolean) : [];
  const long = (row?.text.length ?? 0) > 260;
  const source = row?.url.includes("deezer.com") ? "Deezer" : tx({ ru: "Википедия", en: "Wikipedia", kk: "Уикипедия" });
  const sheet = (
    <div className="vv-sheet-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={name} onClick={onClose}>
      <div className="vv-sheet ac-card" onClick={(event) => event.stopPropagation()}>
        <div className="ac-hero">
          <span className="ac-letter" aria-hidden>{(row?.title || name).slice(0, 1).toUpperCase()}</span>
          {row?.photo ? <img src={row.photo} alt="" decoding="async" onError={(event) => event.currentTarget.remove()} /> : null}
          <div className="ac-close"><BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} /></div>
          <div className="ac-name">
            <h2>{row?.title || name}</h2>
            {row?.genres.length ? <p>{row.genres.slice(0, 3).join(", ")}</p> : null}
          </div>
        </div>
        <div className="ac-body">
          {facts.length ? <p className="ac-facts">{facts.map((fact) => <span key={fact}>{fact}</span>)}</p> : null}
          {songs.length ? <div className="ac-play">
            <button type="button" className="press" onClick={() => play(0)}><Play className="fill-current" aria-hidden />{tx({ ru: "Слушать", en: "Play", kk: "Тыңдау" })}</button>
            {songs.length > 1 ? <button type="button" className="press" onClick={() => play(0, true)}><Shuffle aria-hidden />{tx({ ru: "Вперемешку", en: "Shuffle", kk: "Араластыру" })}</button> : null}
          </div> : null}
          {error ? <p className="mt-3 text-sm text-danger"><FriendlyErrorText error={error} /></p> : null}
          {!error && !row ? <PageLoader compact /> : null}
          {row?.text ? <section>
            <h3>{tx({ ru: "Об исполнителе", en: "About", kk: "Орындаушы туралы" })}</h3>
            <p className="ac-about" data-long={long && !whole ? "" : undefined}>{row.text}</p>
            <p className="ac-more">
              {long ? <button type="button" className="press" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? tx({ ru: "Свернуть", en: "Less", kk: "Жию" }) : tx({ ru: "Читать дальше", en: "Read more", kk: "Толығырақ" })}</button> : null}
              {row.url ? <a className="press" href={row.url} target="_blank" rel="noreferrer">{source}</a> : null}
            </p>
          </section> : row ? <p className="ac-about">{tx({ ru: "Описания пока нет.", en: "No description yet.", kk: "Әзірге сипаттама жоқ." })}{row.url ? <> <a href={row.url} target="_blank" rel="noreferrer">{source}</a></> : null}</p> : null}
          {songs.length ? <section>
            <h3>{tx({ ru: "Треки", en: "Tracks", kk: "Тректер" })}</h3>
            <ol className="ac-songs">{songs.slice(0, all ? 300 : 6).map((song, at) => <li key={song.src}><button type="button" className="press" onClick={() => play(at)}><span aria-hidden>{at + 1}</span><b>{song.title || song.file}</b><Play aria-hidden /></button></li>)}</ol>
            {songs.length > 6 && !all ? <p className="ac-more"><button type="button" className="press" onClick={() => setAll(true)}>{tx({ ru: `Все треки: ${songs.length}`, en: `All tracks: ${songs.length}`, kk: `Барлық трек: ${songs.length}` })}</button></p> : null}
          </section> : null}
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return sheet;
  return createPortal(sheet, document.body);
}
