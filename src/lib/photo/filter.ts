/** Colour matrices, 4 rows of 5: the same numbers draw the preview (an SVG filter) and the saved picture, on every browser. */
export type Matrix = readonly number[];
export type Tune = { light: number; contrast: number; colour: number; warmth: number };
export const EVEN: Tune = { light: 0, contrast: 0, colour: 0, warmth: 0 };
const SAME: Matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** First `a`, then `b`. */
export function join(a: Matrix, b: Matrix): Matrix {
  const out: number[] = [];
  for (let row = 0; row < 4; row++) for (let column = 0; column < 5; column++) {
    let sum = column === 4 ? b[row * 5 + 4]! : 0;
    for (let k = 0; k < 4; k++) sum += b[row * 5 + k]! * a[k * 5 + column]!;
    out.push(sum);
  }
  return out;
}
const scale = (r: number, g: number, b: number, plus = 0): Matrix => [r, 0, 0, 0, plus, 0, g, 0, 0, plus, 0, 0, b, 0, plus, 0, 0, 0, 1, 0];
const contrast = (value: number) => scale(value, value, value, (1 - value) / 2);
function saturate(value: number): Matrix {
  const [r, g, b] = [0.2126, 0.7152, 0.0722].map((part) => part * (1 - value)) as [number, number, number];
  return [r + value, g, b, 0, 0, r, g + value, b, 0, 0, r, g, b + value, 0, 0, 0, 0, 0, 1, 0];
}
const mix = (matrix: Matrix, part: number): Matrix => matrix.map((value, index) => value * part + SAME[index]! * (1 - part));
const SEPIA: Matrix = [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0];
const chain = (...all: Matrix[]) => all.reduce(join, SAME);

export const PHOTO_FILTERS = [
  { id: "none", label: { ru: "Без эффекта", en: "Original", kk: "Эффектсіз" }, matrix: SAME },
  { id: "bright", label: { ru: "Свежесть", en: "Fresh", kk: "Сергек" }, matrix: chain(saturate(1.25), contrast(1.06), scale(1.04, 1.05, 1.06)) },
  { id: "sun", label: { ru: "Солнце", en: "Sun", kk: "Күн" }, matrix: chain(saturate(1.12), scale(1.1, 1.03, 0.88, 0.01)) },
  { id: "ice", label: { ru: "Иней", en: "Frost", kk: "Қырау" }, matrix: chain(saturate(0.88), scale(0.92, 1.01, 1.14, 0.01)) },
  { id: "film", label: { ru: "Плёнка", en: "Film", kk: "Таспа" }, matrix: chain(saturate(0.82), contrast(0.9), scale(1.04, 1, 0.94, 0.035)) },
  { id: "dusk", label: { ru: "Сумерки", en: "Dusk", kk: "Ымырт" }, matrix: chain(saturate(1.08), contrast(1.1), scale(1.03, 0.92, 1.1)) },
  { id: "old", label: { ru: "Старое фото", en: "Old photo", kk: "Ескі фото" }, matrix: chain(mix(SEPIA, 0.72), contrast(0.94)) },
  { id: "drama", label: { ru: "Контраст", en: "Drama", kk: "Контраст" }, matrix: chain(saturate(0.78), contrast(1.32)) },
  { id: "mono", label: { ru: "Чёрно-белое", en: "Mono", kk: "Ақ-қара" }, matrix: saturate(0) },
  { id: "noir", label: { ru: "Нуар", en: "Noir", kk: "Нуар" }, matrix: chain(saturate(0), contrast(1.38)) },
] as const;
export type PhotoFilterId = (typeof PHOTO_FILTERS)[number]["id"];

/** Sliders go from -100 to 100. */
export function photoMatrix(filter: PhotoFilterId, tune: Tune): Matrix {
  const base = PHOTO_FILTERS.find((item) => item.id === filter)?.matrix ?? SAME;
  const light = 1 + tune.light / 200, warm = tune.warmth / 100;
  return chain(base, saturate(1 + tune.colour / 100), contrast(1 + tune.contrast / 200), scale(light * (1 + warm * 0.14), light * (1 + warm * 0.02), light * (1 - warm * 0.14)));
}
export const isSame = (matrix: Matrix) => matrix.every((value, index) => Math.abs(value - SAME[index]!) < 1e-6);

export function paint(pixels: Uint8ClampedArray, m: Matrix) {
  if (isSame(m)) return;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
    pixels[i] = m[0]! * r + m[1]! * g + m[2]! * b + m[4]! * 255;
    pixels[i + 1] = m[5]! * r + m[6]! * g + m[7]! * b + m[9]! * 255;
    pixels[i + 2] = m[10]! * r + m[11]! * g + m[12]! * b + m[14]! * 255;
  }
}
