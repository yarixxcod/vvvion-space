import { getBearerToken } from "@/lib/auth/client";
import { streamOut, xhrCarry, type Tick } from "@/lib/files/stream-out";
import { SONG_MAX, SONG_PART } from "./song-parts";

/** Sends a song to the catalogue part by part. Returns its id; the catalogue takes it with "add-uploaded". */
export async function uploadSong(file: File, onProgress: (tick: Tick) => void, signal: AbortSignal): Promise<string> {
  if (file.size < 1 || file.size > SONG_MAX) throw new Error("файл пустой или больше 300 МБ");
  const id = crypto.randomUUID(), token = getBearerToken(), stored = new Set<number>();
  const carry = xhrCarry((offset) => ({ method: "PUT", url: `/api/music/${id}?part=${offset / SONG_PART}&size=${file.size}`, headers: token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string> }), "не загрузился");
  await streamOut(file, {
    piece: SONG_PART, ahead: 4, onProgress, signal,
    // Parts of a song are stored on their own, in any order: what has been answered is not sent again.
    carry: async (piece, offset, on, stop) => { if (stored.has(offset)) { on.wire(piece.size); on.sent(); return; } await carry(piece, offset, on, stop); stored.add(offset); },
    have: async () => { let at = 0; while (stored.has(at)) at += SONG_PART; return Math.min(at, file.size); },
  });
  return id;
}
