export const COLORS = ["blue", "green", "orange", "red", "violet", "graphite"] as const;
export type ColorName = (typeof COLORS)[number];
export type Theme = { accent: string; deep: string; soft: string; ink: string; muted: string; line: string; paper: string; onDeep: string; bars: string };

const BASE: Record<ColorName, [accent: string, deep: string, soft: string]> = {
  blue: ["1F5FD6", "10264F", "EAF1FD"],
  green: ["0B7A55", "0B3327", "E6F4EE"],
  orange: ["B9500B", "43200A", "FDF0E6"],
  red: ["BE2B3A", "43121B", "FCECEE"],
  violet: ["6A3FCB", "2A1A55", "F1ECFC"],
  graphite: ["3D4756", "1C222B", "EFF1F4"],
};

export function theme(name: ColorName, dark: boolean): Theme {
  const [accent, deep, soft] = BASE[name];
  const light = { blue: "8DB6FF", green: "6FD3AC", orange: "FFB27A", red: "FF9AA5", violet: "BBA2FF", graphite: "B9C4D4" }[name];
  return dark
    ? { accent: light, deep, soft: "23272F", ink: "F3F5F8", muted: "A5ADBA", line: "3A414D", paper: "14171C", onDeep: "FFFFFF", bars: light }
    : { accent, deep, soft, ink: "1A1F28", muted: "5F6978", line: "D5DBE4", paper: "FFFFFF", onDeep: "FFFFFF", bars: accent };
}
export const isColor = (value: unknown): value is ColorName => COLORS.includes(value as ColorName);
