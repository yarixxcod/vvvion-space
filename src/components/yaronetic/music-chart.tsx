import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Minus, Play } from "lucide-react";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { playsText } from "@/components/yaronetic/listen-library";
import { useLang, useTx } from "@/lib/lang";
import { playable } from "@/lib/music/list-core";
import { musicTop, type ChartSong } from "@/lib/music/now";
import { openAlbum, setMode, togglePlay, type Deck } from "@/lib/player/store";

function Line({ song, place, on, playing, onPlay, side }: { song: ChartSong; place: number; on: boolean; playing: boolean; onPlay: () => void; side?: ReactNode }) {
  const tx = useTx(), lang = useLang();
  const { row, info } = useTrackInfo(song.src, song.file);
  const move = song.move === null ? <em>{tx({ ru: "новый", en: "new", kk: "жаңа" })}</em> : song.move > 0 ? <em data-up><ChevronUp aria-hidden />{song.move}</em> : song.move < 0 ? <em data-down><ChevronDown aria-hidden />{-song.move}</em> : <em><Minus aria-hidden /></em>;
  return <li data-on={on || undefined}><button ref={(node) => { row.current = node; }} type="button" className="press" onClick={onPlay}>
    <span className="mc-place"><b>{place}</b>{side === null ? null : move}</span>
    <span className="ls-art"><Play aria-hidden />{info?.cover ? <img src={info.cover} alt="" loading="lazy" decoding="async" /> : null}{on && playing ? <span className="ls-wave"><s /><s /><s /></span> : null}</span>
    <span className="mc-name"><b>{song.title || song.file}</b><small>{song.artist}</small><small>{playsText(song.plays, lang)}</small></span></button></li>;
}

/** What everyone listens to: this week and for all time. */
export function MusicChart({ deck, whole }: { deck: Deck; /** All fifty, not only the first. */ whole?: boolean }) {
  const tx = useTx();
  const [top, setTop] = useState<{ week: ChartSong[]; all: ChartSong[] } | null>(null), [part, setPart] = useState<"week" | "all">("week"), [open, setOpen] = useState(false);
  useEffect(() => { let gone = false; musicTop().then((next) => { if (gone) return; setTop(next); if (next.week.length < 3) setPart("all"); }, () => undefined); return () => { gone = true; }; }, []);
  const rows = top?.[part] ?? [];
  if (!top || top.all.length < 3) return null;
  const most = whole || open ? rows : rows.slice(0, 5);
  const play = (at: number) => { if (deck.track?.src === rows[at]!.src) { togglePlay(); return; } openAlbum(playable(rows), at); setMode("mini"); };
  return <section className="ls-part mc"><header><h4>{tx({ ru: "Чарт VVVion", en: "VVVion chart", kk: "VVVion чарты" })}</h4>
    <div role="group" aria-label={tx({ ru: "За какое время", en: "For what time", kk: "Қай уақытқа" })}>{([["week", tx({ ru: "Неделя", en: "Week", kk: "Апта" })], ["all", tx({ ru: "Всё время", en: "All time", kk: "Барлық уақыт" })]] as const).map(([id, name]) => <button key={id} type="button" className="press" aria-pressed={part === id} onClick={() => setPart(id)}>{name}</button>)}</div></header>
    {rows.length ? <ol>{most.map((song, at) => <Line key={song.src} song={song} place={at + 1} on={deck.track?.src === song.src} playing={deck.playing} onPlay={() => play(at)} side={part === "all" ? null : undefined} />)}</ol>
      : <p className="ls-note">{tx({ ru: "На этой неделе ещё никто не слушал. Включите песню, и она попадёт сюда.", en: "Nobody has listened this week yet. Play a song and it gets here.", kk: "Осы аптада әлі ешкім тыңдаған жоқ." })}</p>}
    {!whole && rows.length > 5 ? <button type="button" className="press ls-add ls-desk-open" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? tx({ ru: "Свернуть чарт", en: "Fold the chart", kk: "Чартты жию" }) : tx({ ru: `Весь чарт: ${rows.length}`, en: `The whole chart: ${rows.length}`, kk: `Бүкіл чарт: ${rows.length}` })}</button> : null}
  </section>;
}
