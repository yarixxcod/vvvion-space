/** Short sounds of the interface. Music lives in `@/lib/player`. */
import { isSoundPack, TONE_FALLBACK, toneOf, type SoundName, type SoundPack } from "@/lib/notification-tones";
export type { SoundName, SoundPack } from "@/lib/notification-tones";

const KEY = "vvvion.sounds";
const PACK_KEY = "vvvion.sound-pack";
const OFFER_KEY = "vvvion.sounds-offered";
const changed = () => window.dispatchEvent(new Event("vvvion-sounds"));
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

export const soundsEnabled = () => read(KEY) === "on";
export function setSoundsEnabled(on: boolean) {
  write(KEY, on ? "on" : "off");
  changed();
  if (on) void warm();
}
export function soundPack(): SoundPack {
  const saved = read(PACK_KEY);
  return isSoundPack(saved) ? saved : "soft";
}
export function setSoundPack(pack: SoundPack) {
  write(PACK_KEY, isSoundPack(pack) ? pack : "soft");
  changed();
}

let context: AudioContext | null = null;
let rest = 0;
const buffers = new Map<string, Promise<AudioBuffer>>();

function audio(): AudioContext | null {
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!context && Context) context = new Context({ latencyHint: "interactive" });
  return context;
}

function sample(live: AudioContext, url: string): Promise<AudioBuffer> {
  const hit = buffers.get(url);
  if (hit) return hit;
  const job = fetch(url, { credentials: "omit", signal: AbortSignal.timeout(6_000) })
    .then((response) => { if (!response.ok) throw new Error(String(response.status)); return response.arrayBuffer(); })
    .then((bytes) => live.decodeAudioData(bytes));
  buffers.set(url, job);
  job.catch(() => buffers.delete(url));
  return job;
}

/** Has the chosen set at hand before the first message comes. */
async function warm() {
  const live = audio();
  if (live) await Promise.allSettled((["message", "ready", "fail"] as const).map((name) => sample(live, toneOf(soundPack(), name).url)));
}

let turn = 0;
async function play(pack: SoundPack, name: SoundName) {
  const live = audio();
  if (!live) return;
  const mine = ++turn;
  const tone = toneOf(pack, name);
  const asked = Date.now();
  try {
    // Without a tap on the page the browser keeps the sound closed, and a late one would only confuse.
    await Promise.race([live.resume(), new Promise((resolve) => window.setTimeout(resolve, 300))]);
    if (live.state !== "running") return;
    const buffer = await sample(live, tone.url).catch(() => sample(live, TONE_FALLBACK));
    if (mine !== turn || Date.now() - asked > 4_000) return;
    const source = live.createBufferSource();
    const gain = live.createGain();
    source.buffer = buffer;
    gain.gain.value = tone.gain;
    source.connect(gain).connect(live.destination);
    source.start();
    window.clearTimeout(rest);
    // An open audio channel costs battery, so it sleeps between sounds.
    rest = window.setTimeout(() => { void live.suspend().catch(() => undefined); }, buffer.duration * 1000 + 1_500);
  } catch { /* a page without sound still works */ }
}

/** A deliberate sample tap must not turn sound on or change its saved tone. */
export function previewNotificationTone(pack: SoundPack) {
  if (typeof window !== "undefined") void play(isSoundPack(pack) ? pack : "soft", "message");
}

let last = 0;
export function playSound(name: SoundName) {
  if (typeof window === "undefined") return;
  if (!soundsEnabled()) {
    // Sounds are off until the person says yes. The question is asked once, when it makes sense.
    if (name === "message" && read(KEY) === null && read(OFFER_KEY) === null) { write(OFFER_KEY, "1"); window.dispatchEvent(new Event("vvvion-sounds-offer")); }
    return;
  }
  const now = Date.now();
  if (now - last < 1_200) return;
  last = now;
  void play(soundPack(), name);
}
