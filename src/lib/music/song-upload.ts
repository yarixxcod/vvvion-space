import { getBearerToken } from "@/lib/auth/client";
import { partSize, SONG_MAX, SONG_PART, songParts } from "./song-parts";

/** Sends a song to the catalogue part by part. Returns its id; the catalogue takes it with "add-uploaded". */
export async function uploadSong(file: File, onProgress: (ratio: number) => void, signal: AbortSignal): Promise<string> {
  if (file.size < 1 || file.size > SONG_MAX) throw new Error("файл пустой или больше 300 МБ");
  const id = crypto.randomUUID(), token = getBearerToken();
  for (let index = 0; index < songParts(file.size); index += 1) {
    const from = index * SONG_PART;
    let last = "сеть пропала";
    for (let attempt = 0; ; attempt += 1) {
      signal.throwIfAborted();
      if (attempt === 4) throw new Error(last);
      if (attempt) await new Promise((done) => setTimeout(done, 700 * attempt));
      const answer = await fetch(`/api/music/${id}?part=${index}&size=${file.size}`, {
        method: "PUT", credentials: "same-origin", signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
        headers: { "content-type": "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: file.slice(from, from + partSize(file.size, index)),
      }).catch(() => null);
      if (answer?.ok) break;
      if (answer) { last = ((await answer.json().catch(() => ({}))) as { message?: string }).message || "не загрузился"; if (answer.status < 500) throw new Error(last); }
    }
    onProgress(Math.min(1, (from + SONG_PART) / file.size));
  }
  return id;
}
