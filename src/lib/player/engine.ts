/**
 * The site's own audio engine: two <audio> elements, one playing and one holding the next track.
 *
 * Without effects the element plays the file as it is, nothing touches the sound. The Web Audio
 * graph is built only when a listener turns the equaliser or the even loudness on.
 */
import { stationOf } from "@/lib/radio/stations";
import { EQ_FREQUENCIES, eqGains, type EqPreset } from "./eq";

export type BufferSpan = { start: number; end: number };
export type EngineEvent = "change" | "ended" | "advanced" | "failed" | "waiting";
export type NextTrack = { src: string } | null;

const RETRY_MS = [700, 2_500, 7_000];
const STALL_MS = 12_000;
/** How early the next track starts so that the start latency of an element does not leave a gap. */
const LEAD = 0.06;
const SILENCE = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA";

type Deck = { node: HTMLAudioElement; src: string; source?: MediaElementAudioSourceNode; fade?: GainNode };
type Graph = { context: AudioContext; bands: BiquadFilterNode[]; preamp: GainNode; levelIn: GainNode; level: DynamicsCompressorNode; limiter: DynamicsCompressorNode };

let decks: [Deck, Deck] | null = null;
/** Radio plays through an element of its own: a station may send no CORS headers, and then the effects graph would only give silence. */
let radio: Deck | null = null;
let onAir = false;
let active = 0;
let wanted = false;
let startAt = 0;
let tries = 0;
let retryTimer = 0;
let stallTimer = 0;
let handover = 0;
let fading = 0;
let unlocked = false;
let volume = 1;
let rate = 1;
let crossfade = 0;
let preset: EqPreset = "flat";
let even = false;
let graph: Graph | null = null;
let nextOf: () => NextTrack = () => null;

const listeners = new Set<(event: EngineEvent) => void>();
const emit = (event: EngineEvent) => { for (const fn of listeners) fn(event); };

export function onEngine(fn: (event: EngineEvent) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The queue tells which track follows; asked again right before every handover. */
export function setNext(fn: () => NextTrack) { nextOf = fn; }

function build(): [Deck, Deck] {
  if (decks) return decks;
  const make = (live = false): Deck => {
    const node = document.createElement("audio");
    node.preload = live ? "none" : "auto";
    // Same-origin files keep their cookies; a disk with its own domain answers with CORS headers.
    if (!live) node.crossOrigin = "anonymous";
    node.setAttribute("playsinline", "");
    node.setAttribute("aria-hidden", "true");
    node.dataset.vvPlayer = "";
    node.hidden = true;
    document.body?.appendChild(node);
    const deck: Deck = { node, src: "" };
    const mine = () => current() === deck;
    for (const type of ["play", "playing", "pause", "loadedmetadata", "durationchange", "progress", "seeked", "ratechange"]) {
      node.addEventListener(type, () => { if (mine()) { if (type === "playing") { tries = 0; watchStall(); } emit("change"); } });
    }
    node.addEventListener("loadedmetadata", () => { if (mine()) place(); });
    node.addEventListener("waiting", () => { if (mine()) { watchStall(); emit("waiting"); } });
    node.addEventListener("timeupdate", () => { if (mine()) { watchStall(); planHandover(); } });
    node.addEventListener("error", () => { if (deck.src && node.getAttribute("src")) { if (mine()) broken(); else forget(deck); } });
    node.addEventListener("ended", () => { if (mine() && deck.src) finished(); });
    return deck;
  };
  decks = [make(), make()];
  radio = make(true);
  return decks;
}

const current = () => (onAir ? radio : decks?.[active] ?? null);
const spare = () => (onAir ? null : decks?.[1 - active] ?? null);

function forget(deck: Deck) {
  deck.src = "";
  deck.node.pause();
  deck.node.removeAttribute("src");
  deck.node.load();
}

function load(deck: Deck, src: string, address = src) {
  deck.src = src;
  deck.node.src = address;
  deck.node.playbackRate = deck === radio ? 1 : rate;
  deck.node.defaultPlaybackRate = deck === radio ? 1 : rate;
  setLevel(deck, 1);
  if (deck !== radio) deck.node.load();
}

function setLevel(deck: Deck, level: number) {
  if (deck.fade) { deck.fade.gain.value = level; deck.node.volume = volume; }
  else deck.node.volume = Math.min(1, Math.max(0, volume * level));
}

function place() {
  const deck = current();
  if (!deck || !(startAt > 0.05)) return;
  try {
    if (Math.abs(deck.node.currentTime - startAt) > 0.35) deck.node.currentTime = startAt;
    if (deck.node.readyState > 0) startAt = 0;
  } catch { /* metadata is not in yet */ }
}

let gesture: ((event: Event) => void) | null = null;
function waitForGesture() {
  if (gesture) return;
  gesture = (event) => {
    if (event.target instanceof Element && event.target.closest("[data-vv-play]")) return;
    dropGesture();
    if (wanted) start();
  };
  window.addEventListener("pointerdown", gesture);
  window.addEventListener("keydown", gesture);
}
function dropGesture() {
  if (!gesture) return;
  window.removeEventListener("pointerdown", gesture);
  window.removeEventListener("keydown", gesture);
  gesture = null;
}

/** iPhones let an element play later only if it has already played inside a tap. */
function unlockSpare() {
  if (unlocked) return;
  const deck = spare();
  if (!deck || deck.src || !navigator.userActivation?.isActive) return;
  unlocked = true;
  deck.node.src = SILENCE;
  void deck.node.play().then(() => { if (!deck.src) { deck.node.pause(); deck.node.removeAttribute("src"); } }).catch(() => { unlocked = false; });
}

function start() {
  const deck = current();
  if (!deck?.src) return;
  void graph?.context.resume().catch(() => undefined);
  unlockSpare();
  deck.node.play().then(dropGesture, (error: unknown) => {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" && current() === deck) waitForGesture();
    emit("change");
  });
  watchStall();
}

function clearTimers() {
  window.clearTimeout(retryTimer);
  window.clearTimeout(stallTimer);
  window.clearTimeout(handover);
  window.clearInterval(fading);
  retryTimer = stallTimer = handover = fading = 0;
}

/** A disk with its own domain may be closed to this network. The same file is then taken through the site. */
function through(src: string) {
  if (!/^\/api\/(?:mega|music)\//.test(src) || /[?&]proxy=1\b/.test(src)) return src;
  return `${src}${src.includes("?") ? "&" : "?"}proxy=1`;
}

function reload() {
  const deck = current();
  if (!deck?.src) return;
  if (deck === radio) {
    // A live stream has no place to go back to: the next address of the station, from this very moment.
    const streams = stationOf(deck.src)?.streams ?? [deck.src];
    load(deck, deck.src, streams[tries % streams.length]);
    if (wanted) start();
    return;
  }
  startAt = deck.node.currentTime || startAt;
  load(deck, deck.src, tries > 0 ? through(deck.src) : deck.src);
  if (wanted) start();
}

function broken() {
  const deck = current();
  if (!deck?.src || retryTimer) return;
  startAt = deck === radio ? 0 : deck.node.currentTime || startAt;
  window.clearTimeout(stallTimer);
  if (navigator.onLine === false) {
    emit("waiting");
    window.addEventListener("online", () => { if (current() === deck && deck.node.error) reload(); }, { once: true });
    return;
  }
  // A file of a wrong format fails the same way every time, one more try is enough for it.
  const limit = deck !== radio && deck.node.error?.code === 3 ? 1 : RETRY_MS.length;
  if (tries >= limit) { tries = 0; emit("failed"); return; }
  const wait = RETRY_MS[tries] ?? 0;
  tries += 1;
  emit("waiting");
  retryTimer = window.setTimeout(() => { retryTimer = 0; if (current() === deck) reload(); }, wait);
}

function watchStall() {
  window.clearTimeout(stallTimer);
  stallTimer = 0;
  if (!wanted) return;
  stallTimer = window.setTimeout(() => {
    const node = current()?.node;
    if (wanted && node && !node.paused && !node.ended && node.readyState < 3) broken();
  }, STALL_MS);
}

/** Loads the next track once the current one is safely ahead, so a weak network is not split in two. */
function warm() {
  const deck = current();
  const other = spare();
  if (!deck || !other || fading) return;
  const next = nextOf();
  if (!next || next.src === deck.src) { if (other.src) forget(other); return; }
  if (other.src === next.src) return;
  const { buffered, duration, currentTime } = deck.node;
  const loaded = buffered.length ? buffered.end(buffered.length - 1) : 0;
  const left = duration - currentTime;
  if (Number.isFinite(duration) && (loaded >= duration - 1 || (left < 25 && loaded - currentTime > 10))) load(other, next.src);
}

export function refreshNext() { if (decks) warm(); }

function planHandover() {
  const deck = current();
  if (!deck || !wanted || handover || fading) return;
  warm();
  const { duration, currentTime, paused } = deck.node;
  if (paused || !Number.isFinite(duration) || duration <= 0) return;
  const other = spare();
  const next = nextOf();
  if (!next || !other || other.src !== next.src || other.node.readyState < 3) return;
  const overlap = crossfade > 0 && duration > crossfade * 3 ? crossfade : 0;
  const left = (duration - currentTime) / rate - (overlap || LEAD);
  if (left > 0.6) return;
  handover = window.setTimeout(() => {
    handover = 0;
    const planned = nextOf();
    if (wanted && current() === deck && !deck.node.paused && planned && spare()?.src === planned.src) swap(overlap);
  }, Math.max(0, left * 1000));
}

function swap(overlap: number) {
  const from = current();
  const to = spare();
  if (!from || !to) return;
  if (overlap) setLevel(to, 0);
  to.node.play().then(() => {
    if (current() !== from || !wanted) { to.node.pause(); return; }
    active = 1 - active;
    tries = 0;
    startAt = 0;
    if (!overlap) {
      // The old track plays its last moment to the end and then frees its element.
      window.setTimeout(() => { if (spare() === from) forget(from); }, 400);
    } else {
      const began = performance.now();
      fading = window.setInterval(() => {
        const part = Math.min(1, (performance.now() - began) / (overlap * 1000));
        setLevel(to, Math.sin((part * Math.PI) / 2));
        setLevel(from, Math.cos((part * Math.PI) / 2));
        if (part < 1) return;
        window.clearInterval(fading);
        fading = 0;
        forget(from);
      }, 40);
    }
    emit("advanced");
    emit("change");
  }, () => { setLevel(to, 1); /* the "ended" event of the current track takes over */ });
}

function finished() {
  window.clearTimeout(handover);
  handover = 0;
  // A station never ends, it is the connection that did.
  if (onAir) { broken(); return; }
  emit("ended");
}

export function enginePlay(src: string, options: { autoplay?: boolean; at?: number } = {}) {
  if (typeof window === "undefined" || !src) return;
  const pair = build();
  dropGesture();
  clearTimers();
  tries = 0;
  wanted = options.autoplay !== false;
  startAt = options.at ?? 0;
  const live = stationOf(src) !== undefined;
  if (live !== onAir) {
    for (const deck of live ? pair : [radio]) if (deck?.src) forget(deck);
    onAir = live;
  }
  if (live && radio) {
    startAt = 0;
    load(radio, src);
    if (wanted) start();
    emit("change");
    return;
  }
  const other = spare();
  if (other?.src === src && other.node.readyState > 0) {
    const old = pair[active]!;
    active = 1 - active;
    forget(old);
    setLevel(pair[active]!, 1);
    place();
  } else {
    const deck = pair[active]!;
    if (other?.src) forget(other);
    if (deck.src !== src || deck.node.error) load(deck, src);
    else { setLevel(deck, 1); if (!options.at) deck.node.currentTime = 0; }
    place();
  }
  if (wanted) start();
  else current()?.node.pause();
  emit("change");
}

export function engineResume() {
  wanted = true;
  const deck = current();
  if (deck?.src && (deck.node.error || (deck === radio && !deck.node.getAttribute("src")))) { tries = 0; reload(); emit("change"); return; }
  if (deck?.node.ended) deck.node.currentTime = 0;
  start();
  emit("change");
}

export function enginePause() {
  wanted = false;
  if (fading) { window.clearInterval(fading); fading = 0; const old = spare(); if (old) forget(old); const deck = current(); if (deck) setLevel(deck, 1); }
  window.clearTimeout(handover);
  window.clearTimeout(retryTimer);
  window.clearTimeout(stallTimer);
  handover = retryTimer = stallTimer = 0;
  dropGesture();
  const paused = current();
  paused?.node.pause();
  // A paused station would go on downloading and would come back with old sound.
  if (paused && paused === radio) { radio.node.removeAttribute("src"); radio.node.load(); }
  emit("change");
}

export function engineStop() {
  wanted = false;
  if (!decks) return;
  clearTimers();
  dropGesture();
  startAt = 0;
  tries = 0;
  for (const deck of [...decks, radio]) if (deck?.src) forget(deck);
  emit("change");
}

export const enginePlaying = () => { const node = current()?.node; return Boolean(node && current()?.src && !node.paused && !node.ended); };
export const engineWanted = () => wanted;
export const engineBuffering = () => { const node = current()?.node; return Boolean(wanted && node && current()?.src && (node.readyState < 3 || node.error || retryTimer)); };
export const engineTime = () => { const node = current()?.node; if (!node || onAir) return 0; return startAt > 0.05 ? startAt : Number.isFinite(node.currentTime) ? node.currentTime : 0; };
export const engineLength = () => { const value = current()?.node.duration ?? 0; return Number.isFinite(value) ? value : 0; };

export function engineSeek(seconds: number) {
  const deck = current();
  if (!deck?.src || deck === radio || !Number.isFinite(seconds)) return;
  window.clearTimeout(handover);
  handover = 0;
  if (deck.node.readyState > 0) { startAt = 0; try { deck.node.currentTime = Math.max(0, seconds); } catch { startAt = seconds; } }
  else startAt = seconds;
  emit("change");
}

export function engineBuffered(): BufferSpan[] {
  const ranges = current()?.node.buffered;
  if (!ranges) return [];
  return Array.from({ length: ranges.length }, (_, i) => ({ start: ranges.start(i), end: ranges.end(i) })).filter((span) => span.end > span.start);
}

export function engineRate(value: number) {
  rate = Math.min(3, Math.max(0.5, value));
  for (const deck of decks ?? []) { deck.node.defaultPlaybackRate = rate; deck.node.playbackRate = rate; }
  emit("change");
}

export function engineVolume(value: number) {
  volume = Math.min(1, Math.max(0, value));
  if (!fading) for (const deck of [...(decks ?? []), ...(radio ? [radio] : [])]) setLevel(deck, 1);
  emit("change");
}

export function engineCrossfade(seconds: number) { crossfade = Math.min(12, Math.max(0, seconds)); }

/** iPhones ignore the volume of a page: the buttons of the phone do that. */
export function volumeWorks() {
  if (typeof document === "undefined") return false;
  const probe = document.createElement("audio");
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

// ---------- sound ----------

function wire(): Graph | null {
  if (graph) return graph;
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return null;
  const pair = build();
  const context = new Context({ latencyHint: "playback" });
  const preamp = context.createGain();
  const bands = EQ_FREQUENCIES.map((frequency, index) => {
    const band = context.createBiquadFilter();
    band.type = index === 0 ? "lowshelf" : index === EQ_FREQUENCIES.length - 1 ? "highshelf" : "peaking";
    band.frequency.value = frequency;
    if (band.type === "peaking") band.Q.value = 0.9;
    return band;
  });
  const levelIn = context.createGain();
  const level = context.createDynamicsCompressor();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  [preamp, ...bands, levelIn, level, limiter, context.destination].reduce<AudioNode | null>((from, to) => { from?.connect(to); return to; }, null);
  for (const deck of pair) {
    deck.source = context.createMediaElementSource(deck.node);
    deck.fade = context.createGain();
    deck.source.connect(deck.fade).connect(preamp);
    setLevel(deck, 1);
  }
  context.addEventListener("statechange", () => { if (wanted && context.state !== "running" && context.state !== "closed") void context.resume().catch(() => undefined); });
  graph = { context, bands, preamp, levelIn, level, limiter };
  return graph;
}

export function engineSound(next: { preset: EqPreset; even: boolean }) {
  preset = next.preset;
  even = next.even;
  if (typeof window === "undefined" || (!graph && preset === "flat" && !even)) return;
  const live = wire();
  if (!live) return;
  const at = live.context.currentTime;
  const gains = eqGains(preset);
  live.bands.forEach((band, index) => band.gain.setTargetAtTime(gains[index] ?? 0, at, 0.05));
  // Room for the loudest boosted band, so that nothing clips.
  live.preamp.gain.setTargetAtTime(10 ** (-Math.max(0, ...gains) / 20), at, 0.05);
  live.level.threshold.setTargetAtTime(even ? -26 : 0, at, 0.05);
  live.level.knee.setTargetAtTime(even ? 18 : 0, at, 0.05);
  live.level.ratio.setTargetAtTime(even ? 3.2 : 1, at, 0.05);
  live.level.attack.setTargetAtTime(0.02, at, 0.05);
  live.level.release.setTargetAtTime(0.35, at, 0.05);
  if (wanted) void live.context.resume().catch(() => undefined);
}

/** For the browser check: how the engine is doing inside. */
export const engineState = () => ({ active, src: current()?.src ?? "", next: spare()?.src ?? "", effects: Boolean(graph), preset, even, rate, volume, crossfade });
