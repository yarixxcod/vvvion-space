import { isMood, musicAsk, namedBy } from "./ask";
import { djMix } from "./dj.server";
import type { ListSong } from "./list-core";
import { findMusic, merged, onlineId, onlineWave, songsBy } from "./catalogs.server";
import { tasteOf, waveSongs } from "./now.server";

/** Music the assistant has found: the player of the person begins it at once. "wave": it goes on by itself. */
export type ChatMusic = { name: string; songs: ListSong[]; wave?: true };
const MOST = 50;

async function liked(userId: string): Promise<ListSong[]> {
  const { musicListsOf, listSongsOf } = await import("./lists");
  const list = (await musicListsOf(userId)).lists.find((row) => row.kind === "liked" && row.count);
  return list ? (await listSongsOf(userId, list.id)).slice(0, 200) : [];
}
/** A song or a musician by name. Null: nothing of this name. */
async function byName(userId: string, text: string): Promise<ChatMusic | null> {
  const found = await findMusic(userId, text);
  const named = namedBy(text, found.songs);
  if (!named) return null;
  if ("artist" in named) {
    const { tracks } = await tasteOf(userId);
    const songs = (await songsBy(userId, named.artist, tracks)).slice(0, MOST);
    return { name: text, songs: songs.length ? songs : found.songs.slice(0, 20) };
  }
  const { song } = named, online = onlineId(song.src);
  const more = online ? await onlineWave(userId, new Set(), 20, online).catch(() => []) : await songsBy(userId, song.artist.split(",")[0]!, (await tasteOf(userId)).tracks).catch(() => []);
  return { name: [song.artist, song.title].filter(Boolean).join(" — "), songs: merged([song], more).slice(0, 25) };
}

/** What the words ask for. Null: they are not about music, and the usual answer goes on. */
export async function musicForWords(userId: string, words: string, lang: string): Promise<(() => Promise<ChatMusic>) | null> {
  const ask = musicAsk(words);
  if (!ask) return null;
  if (ask.kind !== "wish") return () => musicForKind(userId, ask.kind, "", lang);
  if (ask.sure) return () => musicForKind(userId, isMood(ask.text) ? "mood" : "name", ask.text, lang);
  const found = await byName(userId, ask.text).catch(() => null);
  return found ? async () => found : null;
}
export async function musicForKind(userId: string, kind: string, text: string, lang: string): Promise<ChatMusic> {
  if (kind === "liked") {
    const songs = await liked(userId);
    if (!songs.length) throw new Error("В любимых пока пусто. Отметьте песню сердцем в плеере");
    return { name: lang === "en" ? "Liked" : lang === "kk" ? "Таңдаулы" : "Любимое", songs };
  }
  if (kind === "name" && text) { const found = await byName(userId, text).catch(() => null); if (found?.songs.length) return found; }
  if (text) return djMix(userId, { wish: text, lang });
  const songs = await waveSongs(userId);
  if (!songs.length) throw new Error("Включать пока нечего: загрузите песни в Хранилище");
  return { name: lang === "en" ? "My wave" : lang === "kk" ? "Менің толқыным" : "Моя волна", songs, wave: true };
}

/** The tool of the chat. What it found goes to the player past the model, which only tells about it. */
export function musicTool(userId: string, lang: string, give: (music: ChatMusic) => void) {
  return {
    tools: [{ type: "function" as const, function: {
      name: "play_music", description: "Включить музыку в плеере VVVion. Вызывай, только если человек просит включить или поставить музыку. kind: mood — настроение, жанр или занятие; name — исполнитель или песня; wave — что-нибудь на его вкус; liked — его любимые. Не выдумывай, что включил, если ответ с error.",
      parameters: { type: "object", properties: { kind: { type: "string", enum: ["mood", "name", "wave", "liked"] }, text: { type: "string", description: "Настроение или имя, коротко" } }, required: ["kind"], additionalProperties: false },
    } }],
    async invoke(_name: string, input: unknown): Promise<string> {
      const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
      try {
        const music = await musicForKind(userId, typeof args.kind === "string" ? args.kind : "wave", typeof args.text === "string" ? args.text.replace(/\s+/g, " ").trim().slice(0, 200) : "", lang);
        give(music);
        return JSON.stringify({ playing: true, name: music.name, first: music.songs.slice(0, 5).map((song) => `${song.artist} — ${song.title}`), total: music.songs.length });
      } catch (error) { return JSON.stringify({ error: error instanceof Error && /^[А-ЯЁ]/.test(error.message) ? error.message : "Музыка не нашлась" }); }
    },
  };
}
