import type { LibraryTrack } from "./library-core.ts";

/** What a model needs to choose songs and what of its answer is believed. No database here: the rules are tested alone. */
export const DJ_MAX = 350, DJ_SONGS = 25;
const line = (value: string, size: number) => value.replace(/[\0\s|]+/g, " ").trim().slice(0, size);
/** One song per line: a number, who sings, the name, the genre. */
export const songSheet = (tracks: readonly LibraryTrack[], genres: ReadonlyMap<string, string> = new Map()) =>
  tracks.map((track, at) => [at + 1, `${line(track.artist, 60)} — ${line(track.title || track.file, 80)}`, line(track.genre || genres.get(track.src) || "", 40)].filter(Boolean).join("|")).join("\n");

/** Songs named by the wish itself stand first, so that they are never left out of a big library. */
export function shortlist<T extends LibraryTrack>(tracks: readonly T[], wish: string, order: readonly T[]): T[] {
  const words = wish.toLocaleLowerCase("ru").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2);
  const named = words.length ? tracks.filter((track) => { const text = `${track.artist} ${track.title} ${track.genre} ${track.album}`.toLocaleLowerCase("ru"); return words.some((word) => text.includes(word)); }) : [];
  const seen = new Set<string>();
  return [...named.slice(0, DJ_MAX / 2), ...order].filter((track) => !seen.has(track.src) && Boolean(seen.add(track.src))).slice(0, DJ_MAX);
}

export function readMix(answer: string, count: number): { name: string; picks: number[] } {
  const from = answer.indexOf("{"), to = answer.lastIndexOf("}");
  let row: { name?: unknown; songs?: unknown } = {};
  try { row = JSON.parse(answer.slice(from, to + 1)) as typeof row; } catch { /* the numbers are still looked for below */ }
  const raw: unknown[] = Array.isArray(row.songs) ? row.songs : (/\[([\d\s,]+)\]/.exec(answer)?.[1] ?? "").split(",");
  const picks = [...new Set(raw.map(Number).filter((at) => Number.isInteger(at) && at >= 1 && at <= count))].slice(0, DJ_SONGS).map((at) => at - 1);
  return { name: typeof row.name === "string" ? line(row.name.replace(/[«»"]/g, ""), 60) : "", picks };
}

/** Songs the model named itself, for a connected catalogue: "Исполнитель — Песня". */
export function readNamed(answer: string, most = 20): { artist: string; title: string }[] {
  const from = answer.indexOf("{"), to = answer.lastIndexOf("}");
  let raw: unknown;
  try { raw = (JSON.parse(answer.slice(from, to + 1)) as { find?: unknown }).find; } catch { raw = [...answer.matchAll(/"([^"\n]{2,80}\s[—–-]\s[^"\n]{1,100})"/g)].map((found) => found[1]); }
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parts = typeof item === "string" ? /^\s*(.{1,80}?)\s+[—–-]\s+(.{1,100}?)\s*$/.exec(item) : null;
    const key = parts ? `${parts[1]}|${parts[2]}`.toLocaleLowerCase("ru") : "";
    if (!parts || seen.has(key)) return [];
    seen.add(key);
    return [{ artist: line(parts[1]!, 80), title: line(parts[2]!, 100) }];
  }).slice(0, most);
}
