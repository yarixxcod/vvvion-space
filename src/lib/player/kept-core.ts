/** Which songs stay in the browser for the time without a network. No browser here: the rules are tested alone. */
export type KeptSong = { src: string; file: string; title: string; artist: string; /** Times heard to the middle here. */ times: number; /** When it was heard last. */ at: number; /** The size of what is kept; nothing is kept yet when 0. */ bytes: number };
export const KEEP_BYTES = 400 * 1024 * 1024, KEEP_SONG = 40 * 1024 * 1024, KEEP_TIMES = 2, KEEP_ROWS = 600;

/** Only files uploaded here: the catalogue, the Disk and the Megadisk. Songs of a connected service are played and not kept. */
export const mayKeep = (src: string) => /^\/api\/(?:music|mega|disk)\/[A-Za-z0-9_-]{1,120}(?:\?view=1)?$/.test(src);

export function heard(rows: readonly KeptSong[], song: Omit<KeptSong, "times" | "at" | "bytes">, now: number): KeptSong[] {
  const old = rows.find((row) => row.src === song.src);
  return [{ ...old, ...song, title: song.title || old?.title || "", artist: song.artist || old?.artist || "", times: (old?.times ?? 0) + 1, at: now, bytes: old?.bytes ?? 0 }, ...rows.filter((row) => row.src !== song.src)].slice(0, KEEP_ROWS);
}
/** Heard twice, or once with a heart. */
export const wanted = (row: KeptSong, liked: boolean) => mayKeep(row.src) && !row.bytes && row.times >= (liked ? 1 : KEEP_TIMES);
/** What leaves so that a new song fits: seldom heard ones first, among them the forgotten. */
export function leaving(rows: readonly KeptSong[], need: number, most = KEEP_BYTES): string[] {
  const have = rows.filter((row) => row.bytes);
  let size = have.reduce((sum, row) => sum + row.bytes, 0) + need;
  const out: string[] = [];
  for (const row of [...have].sort((a, b) => Math.min(a.times, 5) - Math.min(b.times, 5) || a.at - b.at)) { if (size <= most) break; out.push(row.src); size -= row.bytes; }
  return out;
}
export function readKept(text: string | null): KeptSong[] {
  try {
    const rows: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(rows) ? rows.filter((row): row is KeptSong => Boolean(row) && typeof row === "object" && mayKeep((row as KeptSong).src) && typeof (row as KeptSong).file === "string" && typeof (row as KeptSong).title === "string" && typeof (row as KeptSong).artist === "string" && Number.isFinite((row as KeptSong).times) && Number.isFinite((row as KeptSong).at) && Number.isFinite((row as KeptSong).bytes)).slice(0, KEEP_ROWS) : [];
  } catch { return []; }
}
