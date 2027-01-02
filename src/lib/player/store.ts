/** The queue, its order and everything the player screens show. Sound comes from the engine or from the Android service. */
import { appHas, appRestoreQueue } from "@/lib/app-bridge";
import { haptic } from "@/lib/haptic";
import { bigPicture } from "@/lib/music/online-core";
import { plainSrc, trackLook, type TrackInfo } from "@/lib/music/info";
import type { ListSong } from "@/lib/music/list-core";
import {
  engineBuffered, engineBuffering, engineCrossfade, engineLength, enginePause, enginePlay, enginePlaying, engineRate, engineResume, engineSeek, engineSound,
  engineStop, engineTime, engineVolume, engineWanted, onEngine, refreshNext, setNext, type BufferSpan,
} from "./engine";
import { isEqPreset, type EqPreset } from "./eq";
import { initMediaSessionHandlers, syncMediaSession } from "./media-session";
import {
  nativeAttach, nativeBuffered, nativeDuration, nativeForget, nativeInsert, nativeJump, nativeMeta, nativeMove, nativeNext, nativeOpen, nativeOwns, nativePause, nativePlay,
  nativePlaying, nativePosition, nativePrev, nativeRemove, nativeRepeat, nativeSeek, nativeShow, nativeShuffle, nativeSleep, nativeSound, nativeSpeed, nativeState, nativeStop, nativeTools,
  nativeUi, nativeWatch, type NativePlayerState,
} from "./native";
import { isLive, stationCover, stationOf } from "@/lib/radio/stations";
import { following, moved, movedIndex, shiftedIn, shiftedOut, shuffled, type RepeatMode } from "./queue";

export type { BufferSpan, RepeatMode };
export type Track = {
  key: string; src: string; file: string; title: string; artist: string; album: string; genre: string;
  cover: string | null; tint: string; bitrate: number; sampleRate: number; bits: number; known: boolean;
  /** The cover of the album or the playlist around it, see ListSong. */ art: string; spare: string;
};
export type Song = { src: string; name: string; bytes?: number; /** Known beforehand, as for a podcast: then the file is not read for its tags. */ title?: string; artist?: string; cover?: string | null; art?: string; spare?: string };
export type PlayerMode = "full" | "mini";
export type Panel = "cover" | "lyrics" | "queue" | "sound" | "lists";
export type Sound = { rate: number; volume: number; preset: EqPreset; even: boolean; crossfade: number };
export type Sleep = { until: number } | { track: true } | null;
export type Deck = {
  track: Track | null; queue: readonly Track[]; mode: PlayerMode; panel: Panel; shuffle: boolean; repeat: RepeatMode;
  index: number; playing: boolean; waiting: boolean; trouble: boolean; sound: Sound; sleep: Sleep;
  /** The queue grows by itself. */ wave: boolean; /** The device where it plays now, when that is not this one. */ elsewhere: string;
  /** This player only shows and steers the one on the other device. */ remote: boolean;
};
/** A press for the device that plays. */
export type RemoteAsk = { do: "pause" | "next" | "back"; at?: number } | { do: "seek"; at: number } | { do: "jump"; track: Track } | { do: "add"; songs: Song[]; where: "next" | "end" };

const SAVE_KEY = "vvvion.player";
const SOUND_KEY = "vvvion.player.sound";
const MAX_SAVED = 300;
/** The Android service holds 300 tracks. */
const room = () => (appHas("nativePlayer") ? 300 : 1_000);
const KEEP_MS = 30 * 86_400_000;
/** A saved queue that is still being written belongs to another open tab. */
const OTHER_TAB_MS = 4_500;
const AHEAD = 2;

const listeners = new Set<() => void>();
let queue: Track[] = [];
let index = 0;
let mode: PlayerMode = "full";
let panel: Panel = "cover";
let shuffle = false;
let repeat: RepeatMode = "off";
let history: number[] = [];
let bag: number[] = [];
let sound: Sound = { rate: 1, volume: 1, preset: "flat", even: false, crossfade: 0 };
let sleep: Sleep = null;
let sleepTimer = 0;
let trouble = false;
let wave = false;
let elsewhere = "";
/** What the other device plays: where it was at the moment "since". */
let remote: { at: number; since: number; length: number; playing: boolean } | null = null;
let askRemote: (ask: RemoteAsk) => void = () => undefined;
let failures = 0;
let restored = 0;
let counter = 0;
let booted = false;
/** This page plays the sound itself: a file only the page has, or no app around it. */
let ownSound = false;
/** The app draws the player and holds the music. */
export const playerInApp = () => nativeUi() && !ownSound;

const baseName = (name: string) => name.replace(/\.[^.]+$/, "") || name;
const blank = (src: string, name: string, title = "", artist = ""): Track => ({
  key: `t${(counter += 1)}`, src, file: name, title: title || baseName(name), artist, album: "", genre: "", cover: null, tint: "", bitrate: 0, sampleRate: 0, bits: 0, known: false, art: "", spare: "",
});
const painted = (track: Track, info: TrackInfo): Track => ({
  ...track, title: info.title || baseName(track.file), artist: info.artist, album: info.album, genre: info.genre, cover: info.cover && bigPicture(info.cover), tint: info.tint,
  bitrate: info.bitrate, sampleRate: info.sampleRate, bits: info.bits, known: true,
});
/** A station as a track of the queue. */
const stationTrack = (track: Track): Track => { const station = stationOf(track.src); return station ? { ...track, cover: stationCover(station), tint: station.tint[1], known: true } : track; };
const songOf = (item: Song): Track => ({ ...blank(item.src, item.name, item.title, item.artist), art: item.art ?? "", spare: item.spare ?? "", tint: stationOf(item.src)?.tint[1] ?? "", ...(item.title ? { cover: item.cover ?? null, known: true } : {}) });
/** From a saved queue or from another device: the names are known, an episode has its picture too. */
const keptTrack = (item: ListSong): Track => {
  const track = { ...blank(item.src, item.file, item.title, item.artist), art: item.art ?? "", spare: item.spare ?? "" };
  return item.src.startsWith("/api/podcast/") ? { ...track, cover: item.art || null, known: true } : stationTrack(track);
};
const mayStay = (src: string) => src.startsWith("/api/") || src.startsWith("/sounds/") || isLive(src);

const soundHere = () => (nativeOwns() ? nativePlaying() : enginePlaying() || (engineWanted() && engineBuffering()));
const playingNow = () => (remote ? remote.playing : soundHere());
const waitingNow = () => !remote && (nativeOwns() ? nativeState()?.buffering === true : engineBuffering());
const remoteAt = () => { if (!remote) return 0; const at = remote.at + (remote.playing ? (Date.now() - remote.since) / 1_000 : 0); return remote.length > 0 ? Math.min(at, remote.length) : at; };

function view(): Deck {
  return {
    track: queue[index] ?? null, queue, mode, panel, shuffle, repeat, index, playing: Boolean(queue.length) && playingNow(), waiting: Boolean(queue.length) && waitingNow(), trouble, sound, sleep, wave, elsewhere, remote: remote !== null,
  };
}

export const EMPTY_DECK: Deck = {
  track: null, queue: [], mode: "full", panel: "cover", shuffle: false, repeat: "off", index: 0, playing: false, waiting: false, trouble: false,
  sound: { rate: 1, volume: 1, preset: "flat", even: false, crossfade: 0 }, sleep: null, wave: false, elsewhere: "", remote: false,
};
let snapshot: Deck = EMPTY_DECK;
export const readDeck = () => snapshot;
export function subscribeDeck(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function playerPosition(): number { return remote ? remoteAt() : nativeOwns() ? nativePosition() : engineTime(); }
export function playerLength(): number { return remote ? remote.length : (nativeOwns() ? nativeDuration() : engineLength()) || restored; }
export function playerBuffered(): BufferSpan[] {
  if (remote) return [];
  if (!nativeOwns()) return engineBuffered();
  const end = nativeBuffered();
  return end > 0 ? [{ start: 0, end }] : [];
}

function emit() {
  snapshot = view();
  for (const fn of listeners) fn();
  save();
  sync();
}

function sync() {
  if (nativeOwns() || remote) return;
  const track = queue[index] ?? null;
  syncMediaSession(track, snapshot.playing, playerPosition(), playerLength(), sound.rate);
}

function save() {
  if (!booted) return;
  try {
    const current = queue[index];
    if (!current) { localStorage.removeItem(SAVE_KEY); return; }
    const from = queue.length > MAX_SAVED ? Math.max(0, Math.min(index - 50, queue.length - MAX_SAVED)) : 0;
    const items = queue.slice(from, from + MAX_SAVED).filter((item) => mayStay(item.src));
    if (!items.length) { localStorage.removeItem(SAVE_KEY); return; }
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      items: items.map((item) => ({ src: plainSrc(item.src), file: item.file.slice(0, 180), title: item.title.slice(0, 180), artist: item.artist.slice(0, 180), art: item.art || (item.src.startsWith("/api/podcast/") ? item.cover ?? "" : ""), spare: item.spare })), wave,
      index: Math.max(0, items.indexOf(current)), mode, shuffle, repeat, at: playerPosition(), dur: playerLength(), playing: snapshot.playing && !remote, saved: Date.now(),
    }));
    // Lets a reload go on playing while a new visit starts paused.
    sessionStorage.setItem(SAVE_KEY, "1");
  } catch { /* quota or private mode */ }
}

// ---------- order ----------

function nextIndex(skipOne = false) {
  if (shuffle && queue.length > 1 && !bag.length && repeat !== "off") bag = shuffled(queue.length, index);
  return following({ length: queue.length, index, shuffle, repeat, bag }, skipOne);
}
function step(to: number) {
  history.push(index);
  if (history.length > 200) history.shift();
  bag = bag.filter((item) => item !== to);
  index = to;
  restored = 0;
}

/** Names and covers are read only for what is about to be heard or seen, never for a whole folder at once. */
export function describeTrack(key: string) {
  const track = queue.find((item) => item.key === key);
  if (!track || track.known) return;
  void trackLook(track.src, track.file, track.art, track.spare).then((info) => {
    const at = queue.findIndex((item) => item.key === key);
    if (at < 0) return;
    queue = queue.map((item, i) => (i === at ? painted(item, info) : item));
    if (nativeOwns()) nativeMeta(at, queue[at]!);
    emit();
  }).catch(() => undefined);
}
function describeNear() {
  const near = [index, nextIndex(true), ...Array.from({ length: AHEAD }, (_, at) => index + at + 1)];
  for (const at of new Set(near)) { const track = queue[at]; if (track) describeTrack(track.key); }
}

function begin(at = 0, autoplay = true) {
  const track = queue[index];
  if (!track) return;
  trouble = false;
  remote = null;
  ownSound = true;
  enginePlay(track.src, { at, autoplay });
}
/** Gives an Android app without queue editing the whole queue again, at the same second. */
function reopen(autoplay = nativePlaying()) {
  nativeOpen(queue, index, { shuffle, repeat, autoplay, positionMs: Math.round(nativePosition() * 1000) });
  for (const at of [index + 1, index + 2]) if (queue[at]?.known) nativeMeta(at, queue[at]!);
}
function changed() {
  describeNear();
  if (!nativeOwns()) refreshNext();
  emit();
}

// ---------- what the screens call ----------

export function openAlbum(items: Song[], start = 0, at = 0, endless = false) {
  const all = items.filter((item) => item.src);
  // A huge folder is taken around the chosen track.
  const from = all.length > room() ? Math.max(0, Math.min(start - 20, all.length - room())) : 0;
  const songs = all.slice(from, from + room());
  start -= from;
  if (!songs.length) return;
  bootPlayer();
  wave = endless;
  elsewhere = "";
  remote = null;
  queue = songs.map(songOf);
  index = Math.min(Math.max(0, start), queue.length - 1);
  mode = "full";
  panel = "cover";
  history = [];
  bag = shuffle ? shuffled(queue.length, index) : [];
  restored = 0;
  failures = 0;
  trouble = false;
  if (nativeOpen(queue, index, { shuffle, repeat, autoplay: true, positionMs: Math.round(at * 1000) })) { engineStop(); ownSound = false; applyNativeSound(); if (nativeUi()) { mode = "mini"; nativeShow("full"); } }
  else begin(at);
  describeNear();
  emit();
}

/** Somebody has to carry a press to the other device. */
export function onRemoteAsk(fn: (ask: RemoteAsk) => void) { askRemote = fn; }

/** The song that plays on another device, second by second. Null songs: the queue is the one already here. */
export function followRemote(songs: ListSong[] | null, place: { index: number; at: number; length: number; wave: boolean; from: string }) {
  if (soundHere() || nativeOwns() || (!remote && queue[index] && !mayStay(queue[index]!.src))) return;
  if (!songs && !queue.length) return;
  if (!queue.length) mode = "mini";
  if (!remote) { engineStop(); syncMediaSession(null, false, 0, 0); }
  if (songs?.length) { queue = songs.map(keptTrack); history = []; bag = shuffle ? shuffled(queue.length, index) : []; }
  const before = queue[index]?.key;
  index = Math.min(Math.max(0, place.index), queue.length - 1);
  // A known length is not lost while the other device is still opening the same song.
  const length = place.length || (before === queue[index]?.key ? remote?.length ?? 0 : 0);
  // Half a second of difference between two clocks would only make the line jump.
  const near = remote?.playing && before === queue[index]?.key && Math.abs(remoteAt() - place.at) < 1.2;
  remote = near ? { ...remote!, length } : { at: place.at, since: Date.now(), length, playing: true };
  failures = 0;
  trouble = false;
  wave = place.wave;
  elsewhere = place.from;
  describeNear();
  emit();
}
/** The other device has stopped: the song stands here at the same second. */
export function endRemote(at = remoteAt()) {
  if (!remote) return;
  restored = remote.length;
  remote = null;
  elsewhere = "";
  begin(at, false);
  emit();
}
/** Goes on here from the second the other device has reached. */
export function listenHere() {
  if (!remote) return;
  const at = remoteAt();
  restored = remote.length;
  elsewhere = "";
  failures = 0;
  haptic("light");
  begin(at);
  emit();
}
/** The screen answers at once; the other device confirms it with its next report. */
function remoteTo(next: number, at = 0) {
  if (!remote || !queue[next]) return;
  remote = { at, since: Date.now(), length: next === index ? remote.length : 0, playing: true };
  index = next;
  describeNear();
  emit();
}

/** The queue of another device: it stands here paused and goes on from that second when the person presses play. */
export function adoptQueue(songs: ListSong[], place: { index: number; at: number; length: number; wave: boolean; from: string }) {
  remote = null;
  if (!songs.length || playingNow() || nativeOwns() || (queue[index] && !mayStay(queue[index]!.src))) return;
  if (!queue.length) mode = "mini";
  queue = songs.map(keptTrack);
  index = Math.min(Math.max(0, place.index), queue.length - 1);
  history = [];
  bag = shuffle ? shuffled(queue.length, index) : [];
  failures = 0;
  wave = place.wave;
  elsewhere = place.from;
  restored = place.length;
  begin(place.at, false);
  describeNear();
  emit();
}

export function addSongs(items: Song[], where: "next" | "end") {
  const songs = items.filter((item) => item.src).slice(0, Math.max(0, room() - queue.length)).map(songOf);
  if (!songs.length) return 0;
  if (!queue.length) { openAlbum(items); return songs.length; }
  if (remote) askRemote({ do: "add", songs: items.filter((item) => item.src).slice(0, songs.length), where });
  const at = where === "next" ? index + 1 : queue.length;
  queue = [...queue.slice(0, at), ...songs, ...queue.slice(at)];
  history = shiftedIn(history, at, songs.length);
  bag = shiftedIn(bag, at, songs.length);
  if (shuffle) {
    const fresh = songs.map((_, i) => at + i);
    bag = where === "next" ? [...bag, ...fresh.reverse()] : [...shuffled(fresh.length, -1).map((i) => fresh[i]!), ...bag];
  }
  if (nativeOwns()) { if (nativeTools()) nativeInsert(songs, at); else reopen(); }
  changed();
  return songs.length;
}

export function jumpTo(at: number) {
  if (at === index) { if (!playingNow()) playTrack(); return; }
  if (!queue[at]) return;
  haptic("selection");
  if (remote) { askRemote({ do: "jump", track: queue[at]! }); remoteTo(at); return; }
  step(at);
  failures = 0;
  if (nativeOwns()) { if (nativeTools()) nativeJump(at); else nativeOpen(queue, index, { shuffle, repeat, autoplay: true }); }
  else begin();
  changed();
}

export function moveTrack(from: number, to: number) {
  if (remote || from === to || !queue[from] || !queue[to]) return;
  queue = moved(queue, from, to);
  index = movedIndex(index, from, to);
  history = history.map((item) => movedIndex(item, from, to));
  bag = bag.map((item) => movedIndex(item, from, to));
  if (nativeOwns()) { if (nativeTools()) nativeMove(from, to); else reopen(); }
  changed();
}

export function removeTrack(at: number) {
  if (remote || !queue[at]) return;
  if (queue.length === 1) { closePlayer(); return; }
  const current = at === index;
  const playing = playingNow();
  queue = queue.filter((_, i) => i !== at);
  history = shiftedOut(history, at);
  bag = shiftedOut(bag, at);
  if (at < index) index -= 1;
  if (index >= queue.length) index = 0;
  bag = bag.filter((item) => item !== index);
  if (nativeOwns()) { if (nativeTools()) nativeRemove(at); else nativeOpen(queue, index, { shuffle, repeat, autoplay: playing, positionMs: current ? 0 : Math.round(nativePosition() * 1000) }); }
  else if (current) begin(0, playing);
  changed();
}

export function clearUpcoming() {
  if (remote || queue.length <= index + 1) return;
  queue = queue.slice(0, index + 1);
  history = history.filter((item) => item < queue.length);
  bag = [];
  if (nativeOwns()) reopen();
  changed();
}

/** A file was deleted from a disk. */
export function forgetTrack(id: string) {
  if (!id) return;
  for (let at = queue.length - 1; at >= 0; at -= 1) if (queue[at]?.src.includes(id)) removeTrack(at);
}

/** The words or the cover of a song were changed: the queue reads them again. */
export function renewTrack(id: string) {
  if (!id || !queue.some((item) => item.src.includes(id))) return;
  queue = queue.map((item) => (item.src.includes(id) ? { ...item, known: false } : item));
  describeNear();
  emit();
}

export function playTrack() {
  if (!queue[index]) return;
  if (remote) { listenHere(); return; }
  elsewhere = "";
  haptic("light");
  if (!nativeOwns() && playerInApp()) nativeOpen(queue, index, { shuffle, repeat, autoplay: true, positionMs: Math.round(restored * 1000) });
  else if (nativeOwns()) nativePlay();
  else { failures = 0; trouble = false; engineResume(); }
  emit();
}
export function pauseTrack() {
  haptic("light");
  if (remote) { const at = remoteAt(); askRemote({ do: "pause" }); remote = { ...remote, at, since: Date.now(), playing: false }; emit(); return; }
  if (nativeOwns()) nativePause();
  else enginePause();
  emit();
}
export function togglePlay() { if (playingNow()) pauseTrack(); else playTrack(); }

export function seekTo(seconds: number) {
  if (!Number.isFinite(seconds)) return;
  const length = playerLength();
  const to = Math.max(0, length > 0 ? Math.min(seconds, length - 0.2) : seconds);
  if (remote) { askRemote({ do: "seek", at: to }); remote = { ...remote, at: to, since: Date.now() }; emit(); return; }
  if (nativeOwns()) nativeSeek(to);
  else engineSeek(to);
  save();
  sync();
}

export function goNext(byUser = true) {
  if (byUser) haptic("light");
  if (remote) { askRemote({ do: "next" }); if (!shuffle) remoteTo(index + 1); return; }
  if (nativeOwns()) { nativeNext(); return; }
  const to = nextIndex(byUser);
  if (to < 0) { if (byUser && queue.length === 1) seekTo(0); return; }
  if (to === index) { engineSeek(0); engineResume(); emit(); return; }
  step(to);
  begin();
  changed();
}

export function goPrev() {
  haptic("light");
  if (remote) { askRemote({ do: "back" }); remoteTo(remoteAt() > 3 || index === 0 ? index : index - 1); return; }
  if (nativeOwns()) { nativePrev(); return; }
  if (playerPosition() > 3) { seekTo(0); emit(); return; }
  let to = history.pop() ?? (index > 0 ? index - 1 : repeat === "off" ? -1 : queue.length - 1);
  if (to === index || !queue[to]) to = -1;
  if (to < 0) { seekTo(0); emit(); return; }
  index = to;
  restored = 0;
  begin();
  changed();
}

export function toggleShuffle() {
  shuffle = !shuffle;
  bag = shuffle ? shuffled(queue.length, index) : [];
  if (nativeOwns()) nativeShuffle(shuffle);
  changed();
}
export function cycleRepeat() {
  repeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
  if (nativeOwns()) nativeRepeat(repeat);
  changed();
}
export function setMode(next: PlayerMode) { if (playerInApp()) { nativeShow(next); mode = "mini"; } else mode = next; emit(); }
export function setPanel(next: Panel) { panel = panel === next ? "cover" : next; emit(); }

export function closePlayer() {
  remote = null;
  wave = false;
  elsewhere = "";
  queue = [];
  index = 0;
  history = [];
  bag = [];
  restored = 0;
  failures = 0;
  trouble = false;
  panel = "cover";
  setSleep(null, false);
  nativeStop();
  engineStop();
  ownSound = false;
  emit();
}

// ---------- sound and sleep ----------

/** Speed and the equaliser of the Android service need app 4.0.6; the site hides what will not work. */
export const soundTools = () => !nativeOwns() || nativeTools();
export const canFade = () => !nativeOwns();

function applyNativeSound() {
  if (!nativeTools()) return;
  nativeSpeed(sound.rate);
  nativeSound({ preset: sound.preset, even: sound.even });
}
function applySound() {
  engineRate(sound.rate);
  engineVolume(sound.volume);
  engineCrossfade(sound.crossfade);
  engineSound(sound);
  applyNativeSound();
}
export function setSound(patch: Partial<Sound>) {
  sound = { ...sound, ...patch };
  applySound();
  try { localStorage.setItem(SOUND_KEY, JSON.stringify(sound)); } catch { /* private mode */ }
  emit();
}

export function setSleep(next: { minutes: number } | { track: true } | null, tell = true) {
  window.clearTimeout(sleepTimer);
  sleepTimer = 0;
  if (playerInApp()) nativeSleep(next === null ? 0 : "track" in next ? -1 : next.minutes);
  sleep = next === null ? null : "track" in next ? next : { until: Date.now() + next.minutes * 60_000 };
  if (sleep && "until" in sleep && !playerInApp()) sleepTimer = window.setTimeout(fallAsleep, next && "minutes" in next ? next.minutes * 60_000 : 0);
  if (tell) emit();
}
function fallAsleep() {
  sleep = null;
  sleepTimer = 0;
  if (nativeOwns()) { nativePause(); emit(); return; }
  // Ten quiet seconds instead of a cut.
  const from = sound.volume;
  let left = 20;
  const fade = window.setInterval(() => {
    left -= 1;
    engineVolume(from * Math.max(0, left / 20));
    if (left > 0 && enginePlaying()) return;
    window.clearInterval(fade);
    enginePause();
    engineVolume(sound.volume);
    emit();
  }, 500);
  emit();
}

// ---------- events ----------

function ended() {
  failures = 0;
  if (sleep && "track" in sleep) { sleep = null; enginePause(); engineSeek(0); emit(); return; }
  if (nextIndex() < 0) { enginePause(); engineSeek(0); emit(); return; }
  goNext(false);
}

function failed() {
  failures += 1;
  // Someone who chose a station wants that station, not the next one.
  const to = isLive(queue[index]?.src ?? "") ? -1 : nextIndex(true);
  if (to < 0 || to === index || failures >= Math.min(5, queue.length)) { trouble = true; failures = 0; enginePause(); emit(); return; }
  step(to);
  begin();
  changed();
}

function applyNative(state: NativePlayerState) {
  if (state.event === "progress" || state.event === "ready" || state.event === "seek" || state.event === "state") { if (snapshot.playing !== playingNow() || snapshot.waiting !== waitingNow()) emit(); return; }
  if (nativeUi() && !queue.length && state.active && state.id) { queue = [lone(state)]; index = 0; mode = "mini"; describeNear(); }
  if (state.event === "error" && playerInApp()) { trouble = true; emit(); return; }
  if (state.playing) trouble = false;
  if (state.event === "error") {
    const at = state.index >= 0 && queue[state.index] ? state.index : queue.findIndex((item) => item.src === state.id);
    if (at < 0) return;
    index = at;
    nativeStop();
    begin(state.positionMs > 0 ? state.positionMs / 1000 : 0);
    emit();
    return;
  }
  if (state.event !== "stop" && state.event !== "buffering") {
    const before = index;
    if (state.index >= 0 && state.index < queue.length) index = state.index;
    else if (state.id) { const found = queue.findIndex((item) => item.src === state.id); if (found >= 0) index = found; }
    if (state.repeat === "off" || state.repeat === "one" || state.repeat === "all") repeat = state.repeat;
    shuffle = state.shuffle;
    if (before !== index) {
      if (sleep && "track" in sleep && !playerInApp()) { sleep = null; nativePause(); }
      describeNear();
    }
  }
  emit();
}

type Saved = { items?: unknown; wave?: unknown; index?: unknown; mode?: unknown; shuffle?: unknown; repeat?: unknown; at?: unknown; dur?: unknown; playing?: unknown; saved?: unknown };

function readSaved(): { state: Saved; tracks: Track[]; sameVisit: boolean } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY) ?? sessionStorage.getItem(SAVE_KEY);
    const sameVisit = sessionStorage.getItem(SAVE_KEY) !== null;
    const state = raw && raw !== "1" ? (JSON.parse(raw) as Saved) : null;
    if (!state || !Array.isArray(state.items)) return null;
    const age = Date.now() - (Number(state.saved) || 0);
    if (typeof state.saved === "number" && (age > KEEP_MS || (!sameVisit && state.playing === true && age < OTHER_TAB_MS))) return null;
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const tracks = (state.items as Record<string, unknown>[])
      .filter((item) => item && typeof item === "object" && mayStay(text(item.src)) && typeof item.file === "string")
      .slice(0, MAX_SAVED).map((item) => keptTrack({ src: text(item.src), file: text(item.file), title: text(item.title), artist: text(item.artist), art: text(item.art), spare: text(item.spare) }));
    return tracks.length ? { state, tracks, sameVisit } : null;
  } catch {
    return null;
  }
}

function lone(live: NativePlayerState): Track {
  return stationTrack({ ...blank(live.url || live.id, live.title || "", live.title, live.artist), album: live.album });
}

function restore() {
  const saved = readSaved();
  const live = nativeAttach() ? nativeState() : null;
  if (saved) {
    queue = saved.tracks;
    const known = live?.id ? queue.findIndex((item) => item.src === live.id) : -1;
    // The app went on with another queue while this page was away: show what is really playing.
    if (live && known < 0) { queue = [lone(live)]; index = 0; }
    else index = known >= 0 ? known : Math.min(Math.max(0, Number(saved.state.index) || 0), queue.length - 1);
    mode = saved.sameVisit && saved.state.mode === "full" ? "full" : "mini";
    wave = saved.state.wave === true;
    shuffle = live ? live.shuffle : saved.state.shuffle === true;
    const kept = live ? live.repeat : saved.state.repeat;
    repeat = kept === "one" || kept === "all" ? kept : "off";
    bag = shuffle ? shuffled(queue.length, index) : [];
  } else if (live) {
    queue = [lone(live)];
    index = 0;
    mode = "mini";
    shuffle = live.shuffle;
    repeat = live.repeat;
  }
  if (!queue.length) return;
  // The app keeps its own queue and shows it; the page does not start a second player beside it.
  if (!live && saved && nativeUi() && queue.every((item) => mayStay(item.src))) restored = Math.max(0, Number(saved.state.at) || 0);
  else if (!live && saved) {
    restored = Math.max(0, Number(saved.state.dur) || 0);
    begin(Math.max(0, Number(saved.state.at) || 0), saved.sameVisit && saved.state.playing === true);
  }
  describeNear();
}

/** "Continue" in the app: the queue that the service had before the phone closed it. */
export function resumeNativeQueue() {
  if (!appRestoreQueue() || !nativeAttach()) return false;
  const live = nativeState();
  if (!live?.id && !live?.url) return false;
  const saved = readSaved();
  const at = saved?.tracks.findIndex((item) => item.src === live.id) ?? -1;
  queue = saved && at >= 0 ? saved.tracks : [lone(live)];
  index = Math.max(0, at);
  mode = "mini";
  describeNear();
  emit();
  return true;
}

/** Runs once, when the player first appears on a page. */
export function bootPlayer() {
  if (booted || typeof window === "undefined") return;
  try {
    const kept = JSON.parse(localStorage.getItem(SOUND_KEY) ?? "{}") as Partial<Record<keyof Sound, unknown>>;
    const number = (value: unknown, low: number, high: number, other: number) => (typeof value === "number" && value >= low && value <= high ? value : other);
    sound = { rate: number(kept.rate, 0.5, 2, 1), volume: number(kept.volume, 0, 1, 1), preset: isEqPreset(kept.preset) ? kept.preset : "flat", even: kept.even === true, crossfade: number(kept.crossfade, 0, 12, 0) };
  } catch { /* damaged or private storage: usual sound */ }
  setNext(() => {
    if (sleep && "track" in sleep) return null;
    const track = queue[nextIndex()];
    return track ? { src: track.src } : null;
  });
  onEngine((event) => {
    if (nativeOwns() || remote) return;
    if (event === "advanced") { const to = nextIndex(); if (to >= 0) step(to); failures = 0; changed(); return; }
    if (event === "ended") ended();
    else if (event === "failed") failed();
    else if (snapshot.playing !== playingNow() || snapshot.waiting !== waitingNow()) emit();
    else sync();
  });
  nativeWatch(applyNative);
  applySound();
  restore();
  booted = true;
  applyNativeSound();
  emit();
  window.addEventListener("pagehide", save);
  window.setInterval(() => { if (queue.length && playingNow() && !remote) { save(); sync(); } }, 3_000);
  if (!appHas("nativePlayer")) initMediaSessionHandlers({ play: playTrack, pause: pauseTrack, next: goNext, prev: goPrev, seek: seekTo, shift: (by) => seekTo(playerPosition() + by), stop: closePlayer });
}

/** Leaving the account. */
export function forgetPlayer() {
  closePlayer();
  nativeForget();
  try { localStorage.removeItem(SAVE_KEY); sessionStorage.removeItem(SAVE_KEY); } catch { /* private mode */ }
}
