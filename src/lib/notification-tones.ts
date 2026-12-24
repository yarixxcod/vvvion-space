/**
 * Notification sounds: UI SFX by Yuki Capital, public domain (CC0), taken from the free jsDelivr CDN.
 * The version is pinned, so the files never change and stay in the browser cache for a year.
 */
export const SOUND_PACKS = ["soft", "glass", "wood", "pulse", "drop", "orbit", "dawn", "chime"] as const;
export type SoundPack = (typeof SOUND_PACKS)[number];
export type SoundName = "message" | "ready" | "fail";

export const TONES_ORIGIN = "https://cdn.jsdelivr.net/npm/uisfx@0.4.0/sounds/";
/** Plays when the CDN is closed or the network is gone. */
export const TONE_FALLBACK = "/sounds/message.mp3";

const FILES: Record<SoundName, string> = { message: "receive", ready: "notification", fail: "error" };
/** The set on the CDN and what brings its three sounds to one loudness, measured on the files. */
const SETS: Record<SoundPack, { folder: string; gain: Record<SoundName, number> }> = {
  soft: { folder: "soft", gain: { message: 0.61, ready: 0.6, fail: 0.59 } },
  glass: { folder: "glass", gain: { message: 0.51, ready: 0.53, fail: 0.54 } },
  wood: { folder: "organic", gain: { message: 0.52, ready: 0.52, fail: 0.53 } },
  pulse: { folder: "minimal", gain: { message: 0.62, ready: 0.58, fail: 0.57 } },
  drop: { folder: "rubber", gain: { message: 0.82, ready: 0.77, fail: 0.75 } },
  orbit: { folder: "scifi", gain: { message: 0.65, ready: 0.61, fail: 0.58 } },
  dawn: { folder: "dreamy", gain: { message: 0.45, ready: 0.46, fail: 0.5 } },
  chime: { folder: "zen", gain: { message: 1.26, ready: 1.29, fail: 1.2 } },
};

export function isSoundPack(value: unknown): value is SoundPack {
  return typeof value === "string" && SOUND_PACKS.some((pack) => pack === value);
}

export function toneOf(pack: SoundPack, name: SoundName) {
  const set = SETS[pack];
  return { url: `${TONES_ORIGIN}${set.folder}/${FILES[name]}.mp3`, gain: set.gain[name] };
}
