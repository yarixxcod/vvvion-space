export const EQ_FREQUENCIES = [60, 230, 910, 3_600, 12_000] as const;
export const EQ_PRESETS = ["flat", "bass", "vocal", "bright", "warm", "night"] as const;
export type EqPreset = (typeof EQ_PRESETS)[number];

const GAINS: Record<EqPreset, readonly number[]> = {
  flat: [0, 0, 0, 0, 0],
  bass: [6, 3, 0, 0, 1],
  vocal: [-2, 0, 3, 3, 1],
  bright: [0, -1, 0, 3, 5],
  warm: [3, 2, 0, -1, -2],
  night: [-4, 0, 2, 1, -2],
};

export const isEqPreset = (value: unknown): value is EqPreset => typeof value === "string" && (EQ_PRESETS as readonly string[]).includes(value);
export const eqGains = (preset: EqPreset) => GAINS[preset];
