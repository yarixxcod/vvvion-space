/** Keeps the words of a post readable in both themes: only a colour that cannot be read on what lies under it is moved. */
export type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

const SEEN = 3.6;
const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [23, 22, 26, 1];

/** A colour as the browser computes it: rgb(), rgba() or color(srgb …). */
export function readColor(text: string): Rgba | null {
  const found = /^(rgba?|color)\(\s*(?:srgb\s+)?([^)]+)\)$/i.exec(text.trim());
  if (!found) return null;
  const scale = found[1]!.toLowerCase() === "color" ? 255 : 1;
  const parts = found[2]!.split(/[\s,/]+/).filter(Boolean).map((part) => part.endsWith("%") ? Number.parseFloat(part) / 100 : Number(part));
  if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return null;
  return [parts[0]! * scale, parts[1]! * scale, parts[2]! * scale, parts[3] ?? 1];
}
/** Every colour of a computed gradient. */
export const gradientColors = (text: string): Rgba[] =>
  text.includes("gradient(") ? (text.match(/(?:rgba?|color)\([^()]*\)/gi) ?? []).map(readColor).filter((color) => color !== null) : [];

const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2, 3].map((at) => at === 3 ? 1 : top[at]! * top[3] + under[at]! * (1 - top[3])) as unknown as Rgba;
const light = (color: Rgba) => {
  const [red, green, blue] = color.slice(0, 3).map((value) => { const part = value / 255; return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
};
export function contrast(one: Rgba, two: Rgba): number {
  const a = light(one), b = light(two);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const worst = (ink: Rgba, grounds: readonly Rgba[]) => Math.min(...grounds.map((ground) => contrast(over(ink, ground), ground)));

/** Null: the colour can be read as it is. */
export function readableInk(ink: Rgba, grounds: readonly Rgba[]): Rgba | null {
  if (!grounds.length || worst(ink, grounds) >= SEEN) return null;
  const end = worst(WHITE, grounds) >= worst(BLACK, grounds) ? WHITE : BLACK;
  const high = Math.max(ink[0], ink[1], ink[2]), low = Math.min(ink[0], ink[1], ink[2]);
  // Words without a colour of their own become plain words of the other theme, and a colour keeps its hue.
  const need = high - low < 28 ? 9 : SEEN;
  for (let step = 1; step < 10; step++) {
    const next = [0, 1, 2].map((at) => ink[at]! + ((end[at]! - ink[at]!) * step) / 10).concat(1) as unknown as Rgba;
    if (worst(next, grounds) >= need) return next;
  }
  return end;
}

const TOUCHED = "data-ink";
/** Walks a drawn post. It can be called again after the theme has changed. */
export function settleInk(root: HTMLElement): void {
  // In the middle of a transition the browser answers with the colour of the old theme.
  root.setAttribute("data-still", "");
  try { walk(root); void root.offsetWidth; } finally { root.removeAttribute("data-still"); }
}
function walk(root: HTMLElement): void {
  for (const node of root.querySelectorAll<HTMLElement>(`[${TOUCHED}]`)) { node.style.color = node.getAttribute(TOUCHED) ?? ""; node.removeAttribute(TOUCHED); }
  const under = new Map<Element, readonly Rgba[]>();
  let base: Rgba = [255, 255, 255, 1];
  const layers: Rgba[] = [];
  for (let at: Element | null = root; at; at = at.parentElement) {
    const color = readColor(getComputedStyle(at).backgroundColor);
    if (color && color[3] > 0) layers.push(color);
    if (color && color[3] >= 1) break;
  }
  for (const layer of layers.reverse()) base = over(layer, base);
  under.set(root, [base]);
  for (const node of [...root.querySelectorAll<HTMLElement>("*")].slice(0, 1500)) {
    const look = getComputedStyle(node);
    let grounds = under.get(node.parentElement ?? root) ?? [base];
    const back = readColor(look.backgroundColor);
    if (back && back[3] > 0) grounds = grounds.map((ground) => over(back, ground));
    const stops = gradientColors(look.backgroundImage).slice(0, 8);
    if (stops.length) grounds = stops.flatMap((stop) => grounds.slice(0, 2).map((ground) => over(stop, ground)));
    under.set(node, grounds);
    const ink = readColor(look.color);
    const next = ink && ink[3] > 0 ? readableInk(ink, grounds) : null;
    if (!next) continue;
    node.setAttribute(TOUCHED, node.style.color);
    node.style.color = `rgb(${next.slice(0, 3).map(Math.round).join(", ")})`;
  }
}
