/** One player on every device: the site and the app tell the server what plays, and go on from the same second. */
import { toast } from "sonner";
import { appHas } from "@/lib/app-bridge";
import { txNow } from "@/lib/lang";
import { plainSrc } from "@/lib/music/info";
import { listSrc, playable, type ListSong } from "@/lib/music/list-core";
import { loadMusicLists } from "@/lib/music/lists-client";
import { askMusicNow, musicNow, musicWave, tellMusicNow } from "@/lib/music/now";
import type { NowAsk } from "@/lib/music/now-core";
import { isLive } from "@/lib/radio/stations";
import {
  addSongs, adoptQueue, endRemote, followRemote, goNext, goPrev, jumpTo, onRemoteAsk, pauseTrack, playerLength, playerPosition, readDeck, seekTo, subscribeDeck,
  type Deck, type RemoteAsk, type Track,
} from "./store";

const DEVICE_KEY = "vvvion.player.device";
const SEEN_KEY = "vvvion.player.seen";
/** How often the device that plays reports: seldom alone, often while another screen follows it. */
const BEAT_MS = 10_000, WATCHED_MS = 2_000;
/** How often a screen asks what plays elsewhere: while it follows, and while nothing plays. */
const FOLLOW_MS = 2_500, IDLE_MS = 12_000, GUEST_MS = 60_000;
/** After a press the other device needs a moment to carry it out; an older answer would throw the screen back. */
const HOLD_MS = 3_500;

let device = "";
let told: string | null = null;
let begin = false;
let serverMark = "";
let guest = false;
let had = false;
let feeding = false;
/** The track more was asked for at: an empty answer is not asked for again and again during one song. */
let fedAt = "";
let started = false;
let looked = 0;
let looking = false;
let spoke = 0;
let watched = false;
let hold = 0;
/** The queue taken from another device, and how it looked here. */
let have = { mark: "", local: "" };
/** The player was closed here while the other device goes on: it does not come back by itself. */
let shut = "", lastRemote = "", following = false;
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
  spoke = Date.now();
  try {
    const answer = await tellMusicNow({ data: {
      device, name: deviceName(), playing: deck.playing, wave: deck.wave, begin: pressed, index, at: Math.round(playerPosition() * 1000), length: Math.round(playerLength() * 1000), mark,
      ...(again || mark !== serverMark ? { items: tracks.map(songOf) } : {}),
    } });
    if (answer.need && !again) { begin = pressed; await tell(true); return; }
    if (answer.taken === null) { serverMark = mark; watched = answer.watched === true; if (answer.ask) carryOut(answer.ask, tracks); return; }
    if (!readDeck().playing || begin) return;
    told = null;
    pauseTrack();
    void look(true);
    toast(txNow({ ru: `Музыка играет на другом устройстве: ${answer.taken}`, en: `Music plays on another device: ${answer.taken}`, kk: `Музыка басқа құрылғыда ойнап тұр: ${answer.taken}` }));
  } catch { begin ||= pressed; }
}

/** Pressed on another screen. */
function carryOut(ask: NowAsk, tracks: readonly Track[]) {
  if (!readDeck().playing) return;
  if (ask.do === "pause") pauseTrack();
  else if (ask.do === "next") goNext();
  else if (ask.do === "back") { goPrev(); void tell(); }
  else if (ask.do === "seek") { seekTo(ask.at / 1_000); void tell(); }
  else if (ask.do === "add") addSongs(playable(ask.items ?? []), ask.at ? "next" : "end");
  else { const at = readDeck().queue.findIndex((track) => track.key === tracks[ask.at]?.key); if (at >= 0) jumpTo(at); }
}

/** A press on this screen for the device that plays. */
function press(ask: RemoteAsk) {
  hold = Date.now() + HOLD_MS;
  const data: NowAsk = ask.do === "seek" ? { do: "seek", at: Math.round(ask.at * 1_000) }
    : ask.do === "jump" ? { do: "jump", at: Math.max(0, readDeck().queue.filter(travels).findIndex((track) => track.key === ask.track.key)) }
      : ask.do === "add" ? { do: "add", at: ask.where === "next" ? 1 : 0, items: ask.songs.flatMap(({ src, name, title, artist }) => { const plain = listSrc(plainSrc(src)); return plain ? [{ src: plain, file: name, title: title ?? "", artist: artist ?? "" }] : []; }) }
        : { do: ask.do, at: 0 };
  void askMusicNow({ data }).then(({ ok }) => { if (!ok) { hold = 0; void look(true); } }).catch(() => { hold = 0; });
}

/** What plays on another device is shown here as it goes; what stands there paused appears here paused, at the second it has reached. */
async function look(soon = false) {
  const before = readDeck();
  if ((before.playing && !before.remote) || looking || document.hidden || Date.now() < hold) return;
  if (!soon && Date.now() - looked < (guest ? GUEST_MS : before.remote && before.playing ? FOLLOW_MS : IDLE_MS)) return;
  looking = true;
  looked = Date.now();
  try {
    const known = have.mark && markOf(before.queue) === have.local ? have.mark : "";
    let now;
    try { now = await musicNow({ data: { by: device, mark: known } }); guest = false; } catch { guest = !before.remote; return; }
    const deck = readDeck();
    if ((deck.playing && !deck.remote) || Date.now() < hold) return;
    if (!now || now.device === device) { endRemote(); return; }
    const songs = now.same ? null : now.items;
    const place = { index: now.index, at: now.at / 1000, length: now.length / 1000, wave: now.wave, from: now.name };
    if (now.playing) {
      if (shut === `${now.device}|${now.mark}`) return;
      shut = "";
      if (!songs && markOf(deck.queue) !== have.local) { have = { mark: "", local: "" }; return; }
      told = null;
      lastRemote = `${now.device}|${now.mark}`;
      followRemote(songs, place);
      if (songs) have = { mark: now.mark, local: markOf(readDeck().queue) };
      return;
    }
    shut = "";
    if (deck.remote) { remember(SEEN_KEY, now.stamp); told = null; endRemote(place.at); return; }
    if (recall(SEEN_KEY) === now.stamp) return;
    remember(SEEN_KEY, now.stamp);
    if (!songs) return;
    told = null;
    adoptQueue(songs, { ...place, from: "" });
    have = { mark: now.mark, local: markOf(readDeck().queue) };
  } finally { looking = false; }
}

async function feed() {
  feeding = true;
  try { const more = await musicWave(); if (readDeck().wave) addSongs(playable(more), "end"); } catch { /* asked again at the next track */ }
  feeding = false;
}

function onDeck() {
  const deck = readDeck();
  if (deck.remote) { had = false; following = true; told = null; return; }
  if (!deck.track && following) { shut = lastRemote; following = false; }
  if (deck.track) following = false;
  if (!deck.track) {
    if (had && !guest) void tellMusicNow({ data: { device, close: true } }).catch(() => undefined);
    had = false;
    told = null;
    return;
  }
  had = true;
  if (deck.wave && deck.playing && !feeding && fedAt !== deck.track.key && deck.index >= deck.queue.length - 3) { fedAt = deck.track.key; void feed(); }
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
  onRemoteAsk(press);
  window.setInterval(() => {
    const deck = readDeck();
    if (!deck.playing || deck.remote) void look();
    else if (Date.now() - spoke >= (watched ? WATCHED_MS : BEAT_MS) - 250) void tell();
  }, 1_000);
  // Likes and playlists made on the phone meanwhile are here as well.
  const back = () => { if (document.hidden) return; void look(true); if (!guest) void loadMusicLists(true); };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("focus", () => void look(Date.now() - looked > 2_000));
  void look(true);
}
