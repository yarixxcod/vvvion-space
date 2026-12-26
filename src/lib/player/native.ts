import { appHas, isApp } from "@/lib/app-bridge";
import { isLive } from "@/lib/radio/stations";

export type NativePlayerState = {
  event: "queue" | "track" | "play" | "pause" | "buffering" | "ready" | "seek" | "progress" | "ended" | "error" | "stop" | "sync" | "state";
  available: boolean;
  active: boolean;
  playing: boolean;
  playWhenReady: boolean;
  buffering: boolean;
  state: "idle" | "buffering" | "ready" | "ended";
  index: number;
  count: number;
  id: string;
  url: string;
  title: string;
  artist: string;
  album: string;
  positionMs: number;
  durationMs: number;
  bufferedMs: number;
  repeat: "off" | "one" | "all";
  shuffle: boolean;
  updatedAt: number;
  speed?: number;
  errorCode?: number;
  errorName?: string;
  message?: string;
};

type Item = { src: string; file: string; title: string; artist: string; album: string; cover: string | null };

export const nativeSupported = () => isApp() && appHas("nativePlayer");

/** Radio needs app 4.3.0: older ones would keep the stream in the cache of music and play its old beginning. */
export const nativePlayable = (src: string) => src.startsWith("/api/") || (src.startsWith("https://") && (!isLive(src) || appHas("radio")));

/** The app 4.7.0 draws the whole player itself: the page only knows what plays. */
export const nativeUi = () => isApp() && appHas("playerScreen");
export const nativeShow = (mode: "full" | "mini") => window.VvvionApp?.playerUi?.(mode);
export const nativeSleep = (minutes: number) => window.VvvionApp?.setSleep?.(minutes);

let owns = false;
let last: NativePlayerState | null = null;
const subs = new Set<(state: NativePlayerState) => void>();

export const nativeOwns = () => owns;
export const nativeWatch = (fn: (state: NativePlayerState) => void) => {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
};

export function nativeState(): NativePlayerState | null {
  if (!owns) return null;
  const next = window.VvvionApp?.getState?.() ?? last;
  last = next;
  return next ?? null;
}

export function nativePlaying(): boolean {
  return Boolean(last?.playWhenReady);
}

export function nativePosition(): number {
  const state = last;
  if (!state) return 0;
  const ms = state.playing ? state.positionMs + (Date.now() - state.updatedAt) * (state.speed || 1) : state.positionMs;
  return Math.min(ms, state.durationMs || ms) / 1000;
}

export function nativeDuration(): number {
  return (last?.durationMs ?? 0) / 1000;
}

export function nativeBuffered(): number {
  const ms = last?.bufferedMs ?? 0;
  return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0;
}

function artOf(cover: string | null): string | undefined {
  if (!cover) return undefined;
  if (cover.startsWith("data:image/") || cover.startsWith("https://")) return cover;
  return undefined;
}

const itemOf = (track: Item) => ({
  id: track.src,
  url: track.src,
  title: track.title || track.file,
  artist: track.artist,
  album: track.album,
  artwork: artOf(track.cover),
});

/** Queue edits, speed and sound inside the app (4.0.6 and newer). Older apps get the queue again as a whole. */
export const nativeTools = () => owns && appHas("playerTools");
export const nativeInsert = (tracks: Item[], at: number) => window.VvvionApp?.insertTracks?.(tracks.map((track) => itemOf({ ...track, cover: null })), at);
/** Sign-out: the app deletes the music it kept on the phone. */
export const nativeForget = () => { if (appHas("musicForget")) window.VvvionApp?.forgetMusic?.(); };
export const nativeMove = (from: number, to: number) => window.VvvionApp?.moveTrack?.(from, to);
export const nativeRemove = (index: number) => window.VvvionApp?.removeTrack?.(index);
export const nativeJump = (index: number) => window.VvvionApp?.jumpTo?.(index);
export const nativeSpeed = (rate: number) => window.VvvionApp?.setSpeed?.(rate);
export const nativeSound = (sound: { preset: string; even: boolean }) => window.VvvionApp?.setSound?.(sound);

export function nativeAttach(): boolean {
  if (!nativeSupported()) return false;
  const state = window.VvvionApp?.getState?.();
  if (!state?.active || !state.id) return false;
  owns = true;
  last = state;
  return true;
}

export function nativeOpen(
  queue: Item[],
  index: number,
  opts: { shuffle: boolean; repeat: "off" | "all" | "one"; autoplay: boolean; positionMs?: number },
): boolean {
  if (!nativeSupported() || !queue.length || !queue.every((track) => nativePlayable(track.src))) return false;
  // Only the current picture goes along: hundreds of them would not fit into one call.
  const items = queue.map((track, at) => itemOf(at === index ? track : { ...track, cover: null }));
  const ok = window.VvvionApp?.setQueue?.(items, index, opts) === true;
  owns = ok;
  if (ok) last = window.VvvionApp?.getState?.() ?? last;
  return ok;
}

export function nativeMeta(index: number, track: Item) {
  if (!owns) return;
  window.VvvionApp?.updateMeta?.({
    index,
    title: track.title || track.file,
    artist: track.artist,
    album: track.album,
    artwork: artOf(track.cover),
  });
}

export function nativePlay() {
  window.VvvionApp?.play?.();
}

export function nativePause() {
  window.VvvionApp?.pause?.();
}

export function nativeNext() {
  window.VvvionApp?.next?.();
}

export function nativePrev() {
  window.VvvionApp?.prev?.();
}

export function nativeSeek(sec: number) {
  window.VvvionApp?.seek?.(Math.max(0, Math.round(sec * 1000)));
}

export function nativeShuffle(on: boolean) {
  window.VvvionApp?.setShuffle?.(on);
}

export function nativeRepeat(mode: "off" | "one" | "all") {
  window.VvvionApp?.setRepeat?.(mode);
}

export function nativeStop() {
  owns = false;
  window.VvvionApp?.stop?.();
}

if (typeof window !== "undefined") {
  window.addEventListener("vvvion-app-player", (event) => {
    const state = (event as CustomEvent<NativePlayerState>).detail;
    if (!state) return;
    if (state.event === "stop" || (state.event === "error" && !nativeUi())) owns = false;
    // The app can start a queue without the page: from the lock screen or its own player.
    else if (nativeUi() && state.active) owns = true;
    last = state;
    subs.forEach((fn) => fn(state));
  });
}
