/** One player on every device: the site and the app tell the server what plays, and go on from the same second. */
import { toast } from "sonner";
import { appHas } from "@/lib/app-bridge";
import { txNow } from "@/lib/lang";
import { plainSrc } from "@/lib/music/info";
import { listSrc, playable, type ListSong } from "@/lib/music/list-core";
import { loadMusicLists } from "@/lib/music/lists-client";
import { musicNow, musicWave, tellMusicNow } from "@/lib/music/now";
import { isLive } from "@/lib/radio/stations";
import { addSongs, adoptQueue, pauseTrack, playerLength, playerPosition, readDeck, setElsewhere, subscribeDeck, type Deck, type Track } from "./store";

const DEVICE_KEY = "vvvion.player.device";
const SEEN_KEY = "vvvion.player.seen";
const BEAT_MS = 10_000;
const LOOK_MS = 5_000;

let device = "";
let told: string | null = null;
let begin = false;
let serverMark = "";
let guest = false;
let had = false;
let feeding = false;
let started = false;
let looked = 0;
let timer = 0;

const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
const recall = (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };

function deviceName() {
  const agent = navigator.userAgent;
  const system = /Windows/.test(agent) ? "Windows" : /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  const browser = /YaBrowser/.test(agent) ? "Yandex" : /Edg\//.test(agent) ? "Edge" : /Firefox/.test(agent) ? "Firefox" : /OPR\//.test(agent) ? "Opera" : /Chrome/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "VVVion";
  return [browser, system].filter(Boolean).join(", ");
}

const travels = (track: Track) => isLive(track.src) || listSrc(plainSrc(track.src)) !== null;
const markOf = (tracks: readonly Track[]) => {
  let hash = 2_166_136_261;
  for (const track of tracks) for (let i = 0; i < track.src.length; i += 1) hash = Math.imul(hash ^ track.src.charCodeAt(i), 16_777_619);
  return `${tracks.length}-${(hash >>> 0).toString(36)}`;
};
const songOf = (track: Track): ListSong => ({
  src: plainSrc(track.src), file: track.file, title: track.title, artist: track.artist,
  art: track.art || (track.src.startsWith("/api/podcast/") && track.cover?.startsWith("/api/") ? track.cover : undefined), spare: track.spare || undefined,
});

/** A long queue is sent around the track that plays. */
function sent(deck: Deck) {
  const from = deck.queue.length > 300 ? Math.max(0, Math.min(deck.index - 50, deck.queue.length - 300)) : 0;
  const tracks = deck.queue.slice(from, from + 300).filter(travels);
  return { tracks, index: deck.track ? tracks.indexOf(deck.track) : -1, mark: markOf(tracks) };
}

async function tell(again = false): Promise<void> {
  const deck = readDeck();
  const { tracks, index, mark } = sent(deck);
  if (guest || index < 0) return;
  const pressed = begin;
  begin = false;
  try {
    const answer = await tellMusicNow({ data: {
      device, name: deviceName(), playing: deck.playing, wave: deck.wave, begin: pressed, index, at: Math.round(playerPosition() * 1000), length: Math.round(playerLength() * 1000), mark,
      ...(again || mark !== serverMark ? { items: tracks.map(songOf) } : {}),
    } });
    if (answer.need && !again) { begin = pressed; await tell(true); return; }
    if (answer.taken === null) { serverMark = mark; return; }
    if (!readDeck().playing || begin) return;
    told = null;
    pauseTrack();
    setElsewhere(answer.taken);
    toast(txNow({ ru: `Музыка играет на другом устройстве: ${answer.taken}`, en: `Music plays on another device: ${answer.taken}`, kk: `Музыка басқа құрылғыда ойнап тұр: ${answer.taken}` }));
  } catch { begin ||= pressed; }
}

/** The queue of another device appears here paused, at the second it has reached. */
async function look() {
  if (readDeck().playing || document.hidden || Date.now() - looked < (guest ? 60_000 : LOOK_MS)) return;
  looked = Date.now();
  let now;
  try { now = await musicNow(); guest = false; } catch { guest = true; return; }
  if (readDeck().playing) return;
  if (!now || now.device === device) { setElsewhere(""); return; }
  if (recall(SEEN_KEY) === now.stamp) return;
  remember(SEEN_KEY, now.stamp);
  told = null;
  adoptQueue(now.items, { index: now.index, at: now.at / 1000, length: now.length / 1000, wave: now.wave, from: now.playing ? now.name : "" });
}

async function feed() {
  feeding = true;
  try { const more = await musicWave(); if (readDeck().wave) addSongs(playable(more), "end"); } catch { /* asked again on the next track */ }
  feeding = false;
}

function onDeck() {
  const deck = readDeck();
  if (!deck.track) {
    if (had && !guest) void tellMusicNow({ data: { device, close: true } }).catch(() => undefined);
    had = false;
    told = null;
    return;
  }
  had = true;
  if (deck.wave && deck.playing && !feeding && deck.index >= deck.queue.length - 3) void feed();
  const next = `${deck.queue.length}|${deck.track.key}|${deck.index}|${deck.playing}`;
  if (next === told) return;
  const before = told;
  told = next;
  // A queue that was only restored or taken over says nothing until somebody presses play.
  if (before === null && !deck.playing) return;
  if (deck.playing && !before?.endsWith("|true")) begin = true;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void tell(), 350);
}

export function startMusicSync() {
  // Inside the app the native player speaks for itself.
  if (started || appHas("nativePlayer")) return;
  started = true;
  device = recall(DEVICE_KEY) || `web-${crypto.getRandomValues(new Uint32Array(3)).join("-")}`;
  remember(DEVICE_KEY, device);
  onDeck();
  subscribeDeck(onDeck);
  window.setInterval(() => { if (readDeck().playing) void tell(); }, BEAT_MS);
  // Likes and playlists made on the phone meanwhile are here as well.
  const back = () => { if (document.hidden) return; void look(); if (!guest) void loadMusicLists(true); };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("focus", () => void look());
  void look();
}
