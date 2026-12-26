import { FriendlyErrorText } from "@/components/yaronetic/section-unavailable";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Play } from "lucide-react";
import { BackButton } from "@/components/yaronetic/back-button";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { musicArtist, type ArtistCard } from "@/lib/music/library";
import { openAlbum } from "@/lib/player/store";
import { splitArtists } from "@/lib/music/artists";
import { useTx } from "@/lib/lang";
import { cn } from "@/lib/utils";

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

  const close = tx({ ru: "Закрыть", en: "Close", kk: "Жабу" });
  const sheet = (
    <div className="vv-sheet-scrim fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={name} onClick={onClose}>
      <div className="vv-sheet max-h-[min(32rem,calc(100dvh-1.5rem))] w-full max-w-md overflow-y-auto p-4" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <BackButton onClick={onClose} label={tx({ ru: "Назад", en: "Back", kk: "Артқа" })} />
          <button type="button" className="press hidden h-10 rounded-xl border border-line px-3 text-sm md:inline-flex" onClick={onClose}>
            {close}
          </button>
        </div>
        <div className="mt-2 flex items-center gap-4">
          {row?.image ? <img src={`/api/link-preview?image=${encodeURIComponent(row.image)}`} alt="" className="size-24 shrink-0 rounded-full object-cover" /> : null}
          <div className="min-w-0">
            <p className="font-serif text-2xl leading-tight tracking-tight">{row?.title || name}</p>
            {row?.genres.length ? <p className="mt-1 text-sm text-muted">{row.genres.slice(0, 3).join(", ")}</p> : null}
          </div>
        </div>
        {row?.songs.length ? <button type="button" className="press mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-semibold text-accent-fg" onClick={() => { openAlbum(row.songs.map((song) => ({ src: song.src, name: song.file }))); onClose(); }}>
          <Play className="size-4 fill-current" aria-hidden />{tx({ ru: `Слушать мои треки: ${row.songs.length}`, en: `Play my tracks: ${row.songs.length}`, kk: `Тректерімді тыңдау: ${row.songs.length}` })}
        </button> : null}
        {error ? <p className="mt-3 text-sm text-danger"><FriendlyErrorText error={error} /></p> : null}
        {!error && !row ? <PageLoader compact /> : null}
        {row && !row.text ? <p className="mt-3 text-sm text-muted">{tx({ ru: "Короткой справки не нашлось.", en: "No short note yet.", kk: "Қысқа анықтама табылмады." })}</p> : null}
        {row?.text ? <p className="mt-3 text-sm leading-relaxed text-muted">{row.text}</p> : null}
        {row?.url ? (
          <a href={row.url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs text-faint underline">
            {tx({ ru: "Википедия", en: "Wikipedia", kk: "Уикипедия" })}
          </a>
        ) : null}
      </div>
    </div>
  );
  if (typeof document === "undefined") return sheet;
  return createPortal(sheet, document.body);
}
