import { useEffect, useState, type FormEvent } from "react";
import { ArrowUp, Check, Heart, ListMusic, ListPlus, Music2, Pause, Play, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { useTrackInfo } from "@/components/yaronetic/music-dock";
import { Spinner } from "@/components/yaronetic/spinner";
import { useLang, useTx } from "@/lib/lang";
import { musicMix } from "@/lib/music/dj";
import type { DjMix } from "@/lib/music/dj.server";
import { newList } from "@/lib/music/lists-client";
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

/** Any words about a mood or an occasion, and a model puts the songs together from what is here. */
export function DjCard() {
  const tx = useTx();
  const lang = useLang();
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState("");
  const [mix, setMix] = useState<DjMix | null>(null);
  const [kept, setKept] = useState(false);
  const ideas = [tx({ ru: "Спокойное на вечер", en: "Calm for the evening", kk: "Кешке тыныш әндер" }), tx({ ru: "Для тренировки", en: "For a workout", kk: "Жаттығуға" }), tx({ ru: "В дорогу", en: "For the road", kk: "Жолға" }), tx({ ru: "Сосредоточиться", en: "To focus", kk: "Зейін қоюға" }), tx({ ru: "Когда грустно", en: "When it is sad", kk: "Көңілсіз кезде" })];
  async function ask(text: string) {
    const clean = text.trim();
    if (clean.length < 2 || busy) return;
    setBusy(clean);
    try { const next = await musicMix({ data: { wish: clean, lang } }); setMix(next); setKept(false); setWish(""); openAlbum(playable(next.songs)); setMode("mini"); }
    catch (error) { toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Подборка не собралась. Попробуйте ещё раз", en: "The mix did not come together. Try again", kk: "Таңдама жиналмады. Қайталап көріңіз" })); }
    setBusy("");
  }
  async function keep() {
    if (!mix || kept) return;
    setKept(true);
    try { await newList(mix.name, mix.songs); toast(tx({ ru: "Плейлист сохранён", en: "Playlist saved", kk: "Плейлист сақталды" })); } catch (error) { setKept(false); toast.error(error instanceof Error && error.message ? error.message : tx({ ru: "Не сохранилось", en: "Not saved", kk: "Сақталмады" })); }
  }
  return <section className="ls-dj" aria-busy={Boolean(busy)}>
    <form onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(wish); }}>
      <Sparkles aria-hidden />
      <input value={wish} maxLength={300} enterKeyHint="go" disabled={Boolean(busy)} onChange={(event) => setWish(event.target.value)} aria-label={tx({ ru: "ИИ-диджей: что поставить", en: "AI DJ: what to play", kk: "ЖИ-диджей: не қою керек" })} placeholder={busy || tx({ ru: "ИИ-диджей: что поставить?", en: "AI DJ: what shall I play?", kk: "ЖИ-диджей: не қояйын?" })} />
      <button type="submit" className="press" disabled={Boolean(busy) || wish.trim().length < 2} aria-label={tx({ ru: "Подобрать музыку", en: "Pick the music", kk: "Музыка таңдау" })}>{busy ? <Spinner /> : <ArrowUp aria-hidden />}</button>
    </form>
    {mix ? <div className="ls-dj-mix"><button type="button" className="press" onClick={() => { openAlbum(playable(mix.songs)); setMode("mini"); }}><Play className="fill-current" aria-hidden /><span><b>{mix.name}</b><small>{tx({ ru: `Треков: ${mix.songs.length}`, en: `Tracks: ${mix.songs.length}`, kk: `Трек: ${mix.songs.length}` })}</small></span></button>
      <button type="button" className="press ls-round" disabled={kept} aria-label={tx({ ru: "Сохранить как плейлист", en: "Save as a playlist", kk: "Плейлист етіп сақтау" })} onClick={() => void keep()}>{kept ? <Check aria-hidden /> : <ListPlus aria-hidden />}</button>
      <button type="button" className="press ls-round" aria-label={tx({ ru: "Убрать подборку", en: "Remove the mix", kk: "Таңдаманы алу" })} onClick={() => setMix(null)}><X aria-hidden /></button></div>
      : <div className="ls-dj-ideas" data-no-swipe>{ideas.map((idea) => <button key={idea} type="button" className="press" disabled={Boolean(busy)} onClick={() => void ask(idea)}>{idea}</button>)}</div>}
  </section>;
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
