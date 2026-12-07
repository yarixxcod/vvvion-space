export const SOUND_PACKS = ["soft", "glass", "wood", "pulse", "drop", "orbit", "dawn", "chime"] as const;
export type SoundPack = typeof SOUND_PACKS[number];
type Tone = { f: number; t: number; d: number; type: OscillatorType; end?: number };

export function isSoundPack(value: unknown): value is SoundPack {
  return typeof value === "string" && SOUND_PACKS.some((pack) => pack === value);
}

export function notificationNotes(pack: Exclude<SoundPack, "soft">, fail: boolean): Tone[] {
  if (pack === "glass") return fail
    ? [{ f: 340, t: 0, d: .22, type: "triangle" }]
    : [{ f: 880, t: 0, d: .12, type: "sine" }, { f: 1320, t: .08, d: .16, type: "sine" }];
  if (pack === "wood") return [{ f: fail ? 140 : 220, t: 0, d: .14, type: "triangle" }];
  if (pack === "pulse") return [
    { f: fail ? 180 : 520, t: 0, d: .08, type: "square" },
    { f: fail ? 140 : 520, t: .12, d: .08, type: "square" },
  ];
  if (pack === "drop") return [{ f: fail ? 420 : 720, t: 0, d: .28, type: "sine", end: fail ? 140 : 240 }];
  if (pack === "orbit") return fail
    ? [{ f: 466, t: 0, d: .23, type: "sine", end: 277 }]
    : [{ f: 554, t: 0, d: .20, type: "sine" }, { f: 830, t: .09, d: .23, type: "sine" }];
  if (pack === "dawn") return [
    { f: fail ? 392 : 523, t: 0, d: .22, type: "triangle" },
    { f: fail ? 330 : 659, t: .08, d: .27, type: "sine" },
    ...(!fail ? [{ f: 784, t: .16, d: .24, type: "sine" as const }] : []),
  ];
  return [
    { f: fail ? 440 : 698, t: 0, d: .26, type: "sine" },
    { f: fail ? 349 : 1047, t: .045, d: .30, type: "sine" },
  ];
}
