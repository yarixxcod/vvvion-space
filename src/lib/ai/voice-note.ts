import { speechChunks, voiceText } from "./voice-turn";

export type VoicePart = { text: string; url?: string; seconds: number; known: boolean; bars: number[]; loading?: Promise<void> };
export type VoiceNote = { id: string; parts: VoicePart[] };
export type VoiceState = { id: string; status: "idle" | "loading" | "playing" | "paused"; part: number; time: number; rate: number; error: string; version: number };

const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
const CACHE = "vvvion-tts";
const RATE_KEY = "vvvion.voice.rate";
export const VOICE_RATES = [1, 1.25, 1.5, 2] as const;
const PART_BARS = 24;
const KEEP = 6;

let state: VoiceState = { id: "", status: "idle", part: 0, time: 0, rate: 1, error: "", version: 0 };
const notes = new Map<string, VoiceNote>();
const listeners = new Set<() => void>();
let audio: HTMLAudioElement | null = null;
let epoch = 0;

function patch(next: Partial<VoiceState>) {
  state = { ...state, ...next, version: state.version + 1 };
  for (const listener of listeners) listener();
}

export const subscribeVoice = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const voiceState = () => state;
export const voiceNote = (id: string) => notes.get(id);

function element() {
  if (audio) return audio;
  audio = new Audio();
  audio.setAttribute("playsinline", "true");
  audio.preload = "auto";
  audio.addEventListener("timeupdate", () => {
    if (state.status === "playing" && audio) patch({ time: audio.currentTime });
  });
  audio.addEventListener("ended", () => {
    if (state.status !== "playing") return;
    const note = notes.get(state.id);
    if (note && state.part + 1 < note.parts.length) void play(state.id, state.part + 1, 0);
    else patch({ status: "idle", part: 0, time: 0 });
  });
  // A voice message or video started elsewhere takes over.
  document.addEventListener("play", (event) => {
    if (event.target !== audio && state.status === "playing") audio?.pause();
  }, true);
  // The system (a call, headphones, another player) can pause playback too.
  audio.addEventListener("pause", () => {
    if (state.status === "playing" && audio && !audio.ended) patch({ status: "paused" });
  });
  try {
    const saved = Number(localStorage.getItem(RATE_KEY));
    if ((VOICE_RATES as readonly number[]).includes(saved)) state = { ...state, rate: saved };
  } catch { /* Storage may be disabled. */ }
  return audio;
}

/** Call inside a tap: iOS only lets an element that was started by a gesture speak later on its own. */
export function unlockVoice() {
  const player = element();
  if (state.status !== "idle" || player.dataset.unlocked) return;
  player.src = SILENT;
  void player.play().then(() => { player.dataset.unlocked = "1"; }).catch(() => undefined);
}

async function digest(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function speech(text: string): Promise<Blob> {
  let cache: Cache | undefined, key: Request | undefined;
  try {
    cache = await caches.open(CACHE);
    key = new Request(new URL(`/__vvvion_tts__/${await digest(text)}`, window.location.origin));
    const hit = await cache.match(key);
    if (hit) return await hit.blob();
  } catch { /* Playback does not depend on the cache. */ }
  const res = await fetch("/api/tts", {
    method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }), signal: AbortSignal.timeout(50_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message || "Голос не ответил");
  }
  const blob = await res.blob();
  if (blob.size < 32) throw new Error("Голос не ответил");
  if (cache && key) await cache.put(key, new Response(blob, { headers: { "content-type": blob.type || "audio/mpeg" } })).catch(() => undefined);
  return blob;
}

export function voiceBars(samples: Float32Array, count = PART_BARS): number[] {
  const step = Math.max(1, Math.floor(samples.length / count));
  const levels = Array.from({ length: count }, (_, index) => {
    let sum = 0, seen = 0;
    for (let i = index * step; i < Math.min(samples.length, (index + 1) * step); i += 16) {
      sum += samples[i] * samples[i];
      seen += 1;
    }
    return seen ? Math.sqrt(sum / seen) : 0;
  });
  const top = Math.max(...levels, 0.001);
  return levels.map((level) => Math.max(0.12, level / top));
}

function load(part: VoicePart): Promise<void> {
  if (part.url) return Promise.resolve();
  part.loading ??= (async () => {
    const blob = await speech(part.text);
    try {
      const context = new OfflineAudioContext(1, 1, 44_100);
      const decoded = await context.decodeAudioData(await blob.arrayBuffer());
      part.seconds = decoded.duration;
      part.known = true;
      part.bars = voiceBars(decoded.getChannelData(0));
    } catch { /* An undecodable format still plays; the bars stay flat. */ }
    part.url = URL.createObjectURL(blob);
    patch({});
  })().finally(() => { part.loading = undefined; });
  return part.loading;
}

function makeNote(id: string, text: string): VoiceNote | null {
  const known = notes.get(id);
  const texts = speechChunks(voiceText(text, 6_000));
  if (!texts.length || texts.join("").length < 2) return null;
  if (known && known.parts.map((part) => part.text).join("\n") === texts.join("\n")) return known;
  if (known) forget(known);
  const note: VoiceNote = {
    id,
    parts: texts.map((value) => ({ text: value, seconds: Math.max(1, value.length / 14), known: false, bars: Array<number>(PART_BARS).fill(0.12) })),
  };
  notes.set(id, note);
  for (const [key, old] of notes) {
    if (notes.size <= KEEP) break;
    if (key !== id && key !== state.id) forget(old);
  }
  return note;
}

function forget(note: VoiceNote) {
  for (const part of note.parts) if (part.url) URL.revokeObjectURL(part.url);
  notes.delete(note.id);
}

async function play(id: string, index: number, at: number) {
  const note = notes.get(id);
  const part = note?.parts[index];
  if (!note || !part) return;
  const mine = ++epoch;
  const player = element();
  if (!player.paused) {
    patch({ status: "loading" });
    player.pause();
  }
  patch({ id, part: index, time: at, status: "loading", error: "" });
  try {
    await load(part);
    if (mine !== epoch) return;
    player.src = part.url!;
    player.playbackRate = state.rate;
    if (at > 0) player.currentTime = at;
    await player.play();
    if (mine !== epoch) return;
    patch({ status: "playing" });
    document.querySelectorAll<HTMLAudioElement>("[data-voice-player] audio").forEach((other) => other.pause());
    const next = note.parts[index + 1];
    if (next) void load(next).catch(() => undefined);
  } catch (error) {
    if (mine !== epoch) return;
    const blocked = error instanceof DOMException && error.name === "NotAllowedError";
    // Autoplay was refused: leave a ready message that starts with one tap.
    patch({ status: "paused", error: blocked ? "" : error instanceof Error ? error.message : "Голос не ответил" });
  }
}

export function speakNote(id: string, text: string) {
  if (makeNote(id, text)) void play(id, 0, 0);
}

export function toggleNote(id: string) {
  if (state.id !== id || state.status === "idle") {
    void play(id, 0, 0);
    return;
  }
  if (state.status === "playing") {
    patch({ status: "paused" });
    element().pause();
  } else if (state.status === "loading") stopVoice();
  else void play(id, state.part, state.time);
}

export function seekNote(id: string, ratio: number) {
  const note = notes.get(id);
  if (!note) return;
  let left = Math.min(0.999, Math.max(0, ratio)) * noteSeconds(note);
  for (let index = 0; index < note.parts.length; index += 1) {
    const { seconds } = note.parts[index];
    if (left < seconds || index === note.parts.length - 1) {
      void play(id, index, note.parts[index].known ? left : 0);
      return;
    }
    left -= seconds;
  }
}

export function nextRate() {
  const rate = VOICE_RATES[(VOICE_RATES.indexOf(state.rate as (typeof VOICE_RATES)[number]) + 1) % VOICE_RATES.length];
  element().playbackRate = rate;
  try { localStorage.setItem(RATE_KEY, String(rate)); } catch { /* optional */ }
  patch({ rate });
}

export function stopVoice() {
  epoch += 1;
  patch({ status: "idle", part: 0, time: 0 });
  audio?.pause();
}

export function closeNote(id: string) {
  if (state.id === id) stopVoice();
  const note = notes.get(id);
  if (note) forget(note);
  patch({});
}

export const noteSeconds = (note: VoiceNote) => note.parts.reduce((sum, part) => sum + part.seconds, 0);
