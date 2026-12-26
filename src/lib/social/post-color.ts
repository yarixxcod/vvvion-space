/** The look of a post in a form that a native screen can draw: colours as #aarrggbb or a token of the theme ("@accent"), lengths in pixels. */
export type PostStyle = {
  /** Colour. */ c?: string; /** Background: a colour or a gradient. */ bg?: string | { angle: number; stops: [string, number][] };
  /** Border: width and colour. */ b?: [number, string]; /** Radius. */ r?: number; /** Padding. */ p?: number;
  /** Alignment. */ a?: "left" | "center" | "right"; /** Weight. */ w?: number; /** Italic. */ i?: true; /** Letter spacing in em. */ ls?: number; /** Opacity. */ o?: number;
};

const NAMED: Record<string, string> = {
  white: "ffffff", black: "000000", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", orange: "ffa500", purple: "800080", pink: "ffc0cb", gray: "808080", grey: "808080",
  gold: "ffd700", silver: "c0c0c0", cyan: "00ffff", magenta: "ff00ff", lime: "00ff00", navy: "000080", teal: "008080", violet: "ee82ee", indigo: "4b0082", crimson: "dc143c", tomato: "ff6347", coral: "ff7f50", lavender: "e6e6fa", beige: "f5f5dc", brown: "a52a2a",
};
const TOKENS = new Set(["accent", "accent-fg", "fg", "muted", "faint", "bg", "elev", "subtle", "line", "danger", "ok"]);
const hex = (value: number) => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, "0");
const part = (raw: string, full: number) => raw.endsWith("%") ? (Number.parseFloat(raw) / 100) * full : Number.parseFloat(raw);

export function postColor(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (value === "transparent") return "#00000000";
  if (Object.hasOwn(NAMED, value)) return `#ff${NAMED[value]}`;
  const token = /^var\(\s*--(?:color-)?([a-z-]+)\s*(?:,[^)]*)?\)$/.exec(value)?.[1];
  if (token) return TOKENS.has(token) ? `@${token}` : null;
  const short = /^#([0-9a-f]{3,4})$/.exec(value)?.[1];
  const long = short ? [...short].map((char) => char + char).join("") : /^#([0-9a-f]{6}|[0-9a-f]{8})$/.exec(value)?.[1];
  if (long) return `#${long.slice(6) || "ff"}${long.slice(0, 6)}`;
  const call = /^(rgb|hsl)a?\(([^()]+)\)$/.exec(value);
  if (!call) return null;
  const [one, two, three, four] = call[2]!.split(/[\s,/]+/).filter(Boolean);
  if (!one || !two || !three) return null;
  const alpha = four ? part(four, 1) : 1;
  let rgb: number[];
  if (call[1] === "rgb") rgb = [part(one, 255), part(two, 255), part(three, 255)];
  else {
    const h = ((Number.parseFloat(one) % 360) + 360) % 360, s = Number.parseFloat(two) / 100, l = Number.parseFloat(three) / 100, a = s * Math.min(l, 1 - l);
    rgb = [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); });
  }
  return [alpha, ...rgb].some((item) => !Number.isFinite(item)) ? null : `#${hex(alpha * 255)}${rgb.map(hex).join("")}`;
}

/** Splits by commas that are not inside brackets. */
function pieces(value: string, by = ","): string[] {
  const out: string[] = [];
  let depth = 0, now = "";
  for (const char of value) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (!depth && (by === " " ? /\s/.test(char) : char === by)) { if (now.trim()) out.push(now.trim()); now = ""; } else now += char;
  }
  if (now.trim()) out.push(now.trim());
  return out;
}
const SIDES: Record<string, number> = { "to top": 0, "to top right": 45, "to right top": 45, "to right": 90, "to bottom right": 135, "to right bottom": 135, "to bottom": 180, "to bottom left": 225, "to left bottom": 225, "to left": 270, "to top left": 315, "to left top": 315 };

export function postBackground(raw: string): PostStyle["bg"] | null {
  const value = raw.trim();
  const gradient = /^(?:repeating-)?(linear|radial|conic)-gradient\(([\s\S]+)\)$/i.exec(pieces(value)[0] ?? "");
  if (!gradient) return postColor(pieces(value, " ")[0] ?? "");
  const rows = pieces(gradient[2]!);
  let angle = gradient[1]!.toLowerCase() === "linear" ? 180 : 135;
  const first = rows[0]?.toLowerCase() ?? "";
  if (/^-?[\d.]+(?:deg|turn|rad)$/.test(first)) { const n = Number.parseFloat(first); angle = first.endsWith("turn") ? n * 360 : first.endsWith("rad") ? (n * 180) / Math.PI : n; rows.shift(); }
  else if (first in SIDES) { angle = SIDES[first]!; rows.shift(); }
  else if (!postColor(pieces(first, " ")[0] ?? "")) rows.shift();
  const stops = rows.slice(0, 8).flatMap((row): [string, number | null][] => {
    const [color, at] = pieces(row, " ");
    const ready = postColor(color ?? "");
    return ready ? [[ready, at?.endsWith("%") ? Number.parseFloat(at) / 100 : null]] : [];
  });
  if (!stops.length) return null;
  if (stops.length === 1) return stops[0]![0];
  return { angle: ((Math.round(angle) % 360) + 360) % 360, stops: stops.map(([color, at], index) => [color, Math.min(1, Math.max(0, at ?? index / (stops.length - 1)))]) };
}

function px(raw: string | undefined): number | null {
  const found = /^(-?[\d.]+)(px|rem|em|pt)?$/.exec(raw?.trim().toLowerCase() ?? "");
  if (!found) return null;
  const value = Number(found[1]) * (found[2] === "rem" || found[2] === "em" ? 16 : found[2] === "pt" ? 1.33 : 1);
  return Number.isFinite(value) ? value : null;
}
const near = (value: number, low: number, high: number) => Math.round(Math.min(high, Math.max(low, value)) * 100) / 100;

export function styleOf(raw: string | undefined): PostStyle | undefined {
  if (!raw) return undefined;
  const css = new Map<string, string>();
  for (const row of raw.split(";")) { const at = row.indexOf(":"); if (at > 0) css.set(row.slice(0, at).trim().toLowerCase(), row.slice(at + 1).trim()); }
  const style: PostStyle = {};
  const color = postColor(css.get("color") ?? "");
  if (color) style.c = color;
  const back = postBackground(css.get("background-image") ?? css.get("background") ?? css.get("background-color") ?? "");
  if (back) style.bg = back;
  const border = pieces(css.get("border") ?? "", " ");
  const line = postColor(css.get("border-color") ?? "") ?? border.map(postColor).find(Boolean);
  const width = px(css.get("border-width")) ?? border.map(px).find((item) => item !== null);
  if (line && width && !border.includes("none")) style.b = [near(width, .5, 8), line];
  const radius = css.get("border-radius")?.split(/\s+/)[0];
  if (radius) { const value = radius.endsWith("%") ? 999 : px(radius); if (value) style.r = near(value, 0, 999); }
  const padding = (css.get("padding")?.split(/\s+/) ?? [css.get("padding-top"), css.get("padding-left")]).map(px).filter((item) => item !== null);
  if (padding.length) style.p = near(Math.max(...padding), 0, 40);
  const align = css.get("text-align");
  if (align === "center" || align === "right" || align === "left") style.a = align;
  const weight = css.get("font-weight");
  if (weight) { const value = weight === "bold" || weight === "bolder" ? 700 : weight === "normal" ? 400 : Number(weight); if (value >= 100 && value <= 900) style.w = value; }
  if (css.get("font-style") === "italic") style.i = true;
  const spacing = css.get("letter-spacing");
  if (spacing) { const value = spacing.endsWith("em") && !spacing.endsWith("rem") ? Number.parseFloat(spacing) : (px(spacing) ?? 0) / 16; if (value) style.ls = near(value, -.1, .5); }
  const opacity = Number(css.get("opacity"));
  if (css.has("opacity") && opacity >= 0 && opacity < 1) style.o = near(opacity, .15, 1);
  return Object.keys(style).length ? style : undefined;
}
