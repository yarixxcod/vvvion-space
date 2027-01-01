export const MAX_LISTS = 50;
export const MAX_ITEMS = 1_000;
export type ListSong = {
  src: string; file: string; title: string; artist: string;
  /** The cover of the album or the playlist it stands in: a picture or a song whose cover is worn. It wins over its own. */ art?: string;
  /** The same, only for a song without a cover of its own. */ spare?: string;
  /** How many times everyone has listened to it. Only for the music of VVVion. */ plays?: number;
};
export type MusicList = { id: string; kind: "list" | "liked"; name: string; count: number; /** The song whose cover the playlist wears. */ art: string };

/** Only files of the site itself, without tokens or download switches. */
const SRC = /^\/api\/(?:mega|disk|circle-file|post-file|podcast|music|yandex)\/[A-Za-z0-9_-]{1,120}$/;

export function listSrc(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 400) return null;
  const [path = "", query = ""] = value.split("?");
  if (!SRC.test(path)) return null;
  const from = new URLSearchParams(query);
  const keep = new URLSearchParams();
  for (const name of ["view", "room"]) if (from.get(name) === "1") keep.set(name, "1");
  const left = keep.toString();
  return left ? `${path}?${left}` : path;
}

/** The same songs as the player takes them. */
export const playable = (songs: readonly ListSong[]) => songs.map(({ src, file, art, spare }) => ({ src, name: file, art, spare }));

const line = (value: unknown, size: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, size) : "");

export const listName = (value: unknown) => line(value, 80);
export const isListId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

export function listSongs(value: unknown): ListSong[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, MAX_ITEMS).flatMap((raw) => {
    const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const src = listSrc(row.src);
    const file = line(row.file, 180);
    if (!src || !file || seen.has(src)) return [];
    seen.add(src);
    return [{ src, file, title: line(row.title, 180), artist: line(row.artist, 180) }];
  });
}
