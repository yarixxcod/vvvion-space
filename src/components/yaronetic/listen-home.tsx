import { useEffect, useState } from "react";
import { Heart, ListMusic, Music2, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { Spinner } from "@/components/yaronetic/spinner";
import { useTx } from "@/lib/lang";
import { playable, type ListSong, type MusicList } from "@/lib/music/list-core";
import { musicRecent, musicWave } from "@/lib/music/now";
import { openAlbum, setMode, togglePlay, type Deck } from "@/lib/player/store";

/** The endless music: one press, and it goes on by itself, close to what the person likes. */
export function WaveCard({ deck }: { deck: Deck }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const on = deck.wave && deck.track !== null;
  const playing = on && deck.playing;
  async function press() {
    if (on) { togglePlay(); return; }
    setBusy(true);
    try {
      const songs = await musicWave();
      if (songs.length) { openAlbum(playable(songs), 0, 0, true); setMode("mini"); }
      else toast(tx({ ru: "Волне пока не из чего выбирать. Загрузите музыку на Мегадиск", en: "The wave has nothing to pick from yet. Upload music to the Megadisk", kk: "Толқынға таңдайтын ештеңе жоқ. Мегадискіге музыка жүктеңіз" }));
    } catch { toast.error(tx({ ru: "Волна не запустилась. Попробуйте ещё раз", en: "The wave did not start. Try again", kk: "Толқын іске қосылмады. Қайталап көріңіз" })); }
    setBusy(false);
  }
  return <button type="button" className="press ls-wavecard" data-on={playing ? "" : undefined} aria-pressed={playing} onClick={() => void press()}>
    <i aria-hidden /><i aria-hidden /><i aria-hidden />
    <span className="ls-wavecard-play">{busy || (on && deck.waiting) ? <Spinner /> : playing ? <Pause className="fill-current" aria-hidden /> : <Play className="fill-current" aria-hidden />}</span>
    <span className="ls-wavecard-text"><b>{tx({ ru: "Моя волна", en: "My wave", kk: "Менің толқыным" })}</b>
      <small>{on && deck.track ? [deck.track.title, deck.track.artist].filter(Boolean).join(" · ") : tx({ ru: "Музыка без конца по вашему вкусу", en: "Endless music to your taste", kk: "Талғамыңызға сай шексіз музыка" })}</small></span>
  </button>;
}

function SongCard({ song, onPlay }: { song: ListSong; onPlay: () => void }) {
  const { row, info } = useTrackInfo(song.src, song.file, song.art, song.spare);
  return <button ref={(node) => { row.current = node; }} type="button" className="press ls-card" onClick={onPlay}>
    <span className="ls-art"><Music2 aria-hidden />{info?.cover ? <img src={info.cover} alt="" loading="lazy" decoding="async" /> : null}</span><b>{info?.title || song.title || song.file}</b><small>{info?.artist || song.artist}</small></button>;
}

/** What was heard on any device, the last first. */
export function RecentSongs({ deck }: { deck: Deck }) {
  const tx = useTx();
  const [songs, setSongs] = useState<ListSong[]>([]);
  const now = deck.track?.src ?? "";
  useEffect(() => {
    let gone = false;
    // The song that has just begun gets to the server a moment later.
    const timer = window.setTimeout(() => { musicRecent().then((next) => { if (!gone) setSongs(next); }, () => undefined); }, now ? 1_800 : 0);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [now]);
  if (songs.length < 2) return null;
  return <section className="ls-part"><h4>{tx({ ru: "Недавно слушали", en: "Listened recently", kk: "Жақында тыңдалған" })}</h4>
    <div className="ls-row" data-no-swipe>{songs.map((song, at) => <SongCard key={song.src} song={song} onPlay={() => { openAlbum(playable(songs), at); setMode("mini"); }} />)}</div></section>;
}

/** The face of a playlist: the cover it was given or that of its first song. */
export function ListFace({ list }: { list: MusicList }) {
  return list.art ? <SongFace src={list.art} /> : list.kind === "liked" ? <Heart className="fill-current" aria-hidden /> : <ListMusic aria-hidden />;
}
function SongFace({ src }: { src: string }) {
  const { row, info } = useTrackInfo(src, "");
  return <><ListMusic aria-hidden /><span ref={(node) => { row.current = node; }} aria-hidden />{info?.cover ? <img src={info.cover} alt="" /> : null}</>;
}
