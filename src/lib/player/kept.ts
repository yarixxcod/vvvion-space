/** Songs heard often stay in the browser by themselves and play without a network. The service worker gives them to the player. */
import { useSyncExternalStore } from "react";
import { appHas } from "@/lib/app-bridge";
import { plainSrc } from "@/lib/music/info";
import { likedHere } from "@/lib/music/lists-client";
import { heard, KEEP_SONG, leaving, mayKeep, readKept, wanted, type KeptSong } from "./kept-core";
import { playerLength, playerPosition, readDeck, subscribeDeck } from "./store";

export type { KeptSong };
/** The same name stands in public/sw.js and public/offline.html. */
const SONGS = "vvvion-songs-1", KEY = "vvvion.songs.kept";
const EMPTY: KeptSong[] = [];
let rows: KeptSong[] = EMPTY, shown: KeptSong[] = EMPTY, loaded = false, busy = false, started = false, done = "";
const listeners = new Set<() => void>();
/** The app keeps songs itself, much more of them. */
const able = () => typeof window !== "undefined" && "caches" in window && Boolean(navigator.serviceWorker?.controller) && !appHas("nativePlayer");

function put(next: KeptSong[]) {
  rows = next;
  shown = next.filter((row) => row.bytes);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* no room or private mode */ }
  for (const fn of listeners) fn();
}
function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { rows = readKept(localStorage.getItem(KEY)); } catch { rows = EMPTY; }
  shown = rows.filter((row) => row.bytes);
  if (!shown.length || !("caches" in window)) return;
  // The browser may have taken the files back, or the account has changed.
  void caches.open(SONGS).then((cache) => cache.keys()).then((keys) => {
    const have = new Set(keys.map((key) => { const url = new URL(key.url); return url.pathname + url.search; }));
    if (shown.some((row) => !have.has(row.src))) put(rows.map((row) => (row.bytes && !have.has(row.src) ? { ...row, bytes: 0 } : row)));
  }).catch(() => undefined);
}

async function keepNext() {
  const row = rows.find((one) => wanted(one, likedHere(one.src)));
  const line = (navigator as { connection?: { saveData?: boolean } }).connection;
  if (busy || !row || !navigator.onLine || line?.saveData || !able()) return;
  busy = true;
  let bytes = -1;
  try {
    const answer = await fetch(row.src, { headers: { "x-keep": "1" } });
    const size = Number(answer.headers.get("content-length") || 0);
    if (answer.status === 200 && (answer.headers.get("content-type") ?? "").startsWith("audio/") && size <= KEEP_SONG) {
      const sound = await answer.blob();
      if (sound.size && sound.size <= KEEP_SONG) {
        const cache = await caches.open(SONGS);
        const gone = leaving(rows, sound.size);
        for (const src of gone) await cache.delete(src);
        await cache.put(row.src, new Response(sound, { headers: { "content-type": sound.type || "audio/mpeg", "content-length": String(sound.size) } }));
        bytes = sound.size;
        navigator.serviceWorker.controller?.postMessage({ type: "songs" });
        if (gone.length) put(rows.map((one) => (gone.includes(one.src) ? { ...one, bytes: 0, times: 0 } : one)));
      }
    } else await answer.body?.cancel();
  } catch { /* the network or the room; after another listen it is tried again */ }
  busy = false;
  // What could not be kept waits for the next time it is heard.
  put(rows.map((one) => (one.src === row.src ? { ...one, ...(bytes > 0 ? { bytes } : { times: 0 }) } : one)));
}

/** Once in a page: counts what was heard to the middle. */
export function watchSongs() {
  if (started || typeof window === "undefined") return;
  started = true;
  load();
  window.setInterval(() => {
    const deck = readDeck(), track = deck.track;
    if (!track || !deck.playing || deck.remote || deck.elsewhere) return;
    const src = plainSrc(track.src), length = playerLength();
    if (!mayKeep(src) || done === track.key || !(length > 20) || playerPosition() < Math.min(length / 2, 60)) return;
    done = track.key;
    put(heard(rows, { src, file: track.file.slice(0, 180), title: track.title.slice(0, 180), artist: track.artist.slice(0, 180) }, Date.now()));
    window.setTimeout(() => void keepNext(), 4_000);
  }, 5_000);
  // The same song once more is one more listen.
  let last = "";
  subscribeDeck(() => { const key = readDeck().track?.key ?? ""; if (key !== last) { last = key; done = ""; } });
}
export async function dropKept(src?: string) {
  if ("caches" in window) { if (src) await caches.open(SONGS).then((cache) => cache.delete(src)).catch(() => false); else await caches.delete(SONGS).catch(() => false); }
  navigator.serviceWorker?.controller?.postMessage({ type: "songs" });
  put(rows.map((row) => (!src || row.src === src ? { ...row, bytes: 0, times: 0 } : row)));
}
/** The account has left this browser. */
export function forgetKept() { rows = shown = EMPTY; try { localStorage.removeItem(KEY); } catch { /* private mode */ } if ("caches" in window) void caches.delete(SONGS).catch(() => false); for (const fn of listeners) fn(); }
const subscribe = (fn: () => void) => { load(); listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useKeptSongs = () => useSyncExternalStore(subscribe, () => shown, () => EMPTY);
