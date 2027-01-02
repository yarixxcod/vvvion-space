import { bigPicture } from "@/lib/music/yandex-core";
import { mobileError } from "./http.server";

/** The app keeps one picture of a song for the list and for the big player. */
const clear = <T extends { art?: string }>(songs: readonly T[]): T[] => songs.map((song) => (song.art ? { ...song, art: bigPicture(song.art) } : song));
const said = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch (error) {
    if (error instanceof Error && /^[А-ЯЁ]/.test(error.message) && error.message.length < 180) return mobileError(/не найден/i.test(error.message) ? 404 : 400, error.message);
    throw error;
  }
};

/** Lists and likes; with `list`, the songs of one; with `lyrics` or `artist`, what is known about a track. */
export function musicFor(userId: string, query: URLSearchParams) {
  return said<unknown>(async () => {
    const text = (name: string, size = 180) => (query.get(name) ?? "").slice(0, size);
    switch (query.get("what")) {
      case "list": { const { listIdOf, listSongsOf } = await import("@/lib/music/lists"); return { songs: await listSongsOf(userId, listIdOf({ id: query.get("id") })) }; }
      case "lyrics": return (await import("@/lib/music/lyrics")).lyricsOf({ track: text("track"), artist: text("artist"), album: text("album"), duration: Number(query.get("duration")) });
      case "artist": { const name = text("name", 120).trim(); if (name.length < 2) return mobileError(400, "Имя слишком короткое"); return (await import("@/lib/music/library.server")).artistOf(userId, name, query.get("lang") === "en" ? "en" : query.get("lang") === "kk" ? "kk" : "ru"); }
      case "catalog": return (await import("@/lib/music/catalog.server")).catalogOf();
      case "tracks": { const { catalogPick, catalogSongs } = await import("@/lib/music/catalog.server"); return { songs: await catalogSongs(catalogPick(Object.fromEntries(query))) }; }
      case "library": return (await import("@/lib/music/library.server")).libraryOf(userId);
      case "now": return { now: await (await import("@/lib/music/now.server")).nowOf(userId, { by: text("by", 64), mark: text("mark", 40) }) };
      case "wave": return { songs: clear(await (await import("@/lib/music/now.server")).waveSongs(userId)) };
      case "charts": return (await import("@/lib/music/charts.server")).musicCharts();
      case "recent": return { songs: await (await import("@/lib/music/now.server")).recentSongs(userId) };
      case "online": { const shelf = await (await import("@/lib/music/yandex.server")).yandexShelf(userId); return { ...shelf, chart: clear(shelf.chart) }; }
      case "find": { const found = await (await import("@/lib/music/catalogs.server")).findMusic(userId, text("q", 100)); return { ...found, songs: clear(found.songs) }; }
      case "online-find": { const found = await (await import("@/lib/music/yandex.server")).yandexSearch(userId, text("q", 100)); return { ...found, songs: clear(found.songs) }; }
      case "online-songs": return { songs: clear(await (await import("@/lib/music/yandex.server")).yandexPick(userId, text("pick", 40))) };
      case "songs": { const { libraryPick, librarySongs } = await import("@/lib/music/library.server"); return { songs: await librarySongs(userId, libraryPick(Object.fromEntries(query))) }; }
      default: return (await import("@/lib/music/lists")).musicListsOf(userId);
    }
  });
}

export function musicAct(userId: string, body: Record<string, unknown>) {
  return said<unknown>(async () => {
    const lists = await import("@/lib/music/lists");
    switch (body.action) {
      case "like": return lists.likeOf(userId, lists.likeInput(body));
      case "like-artist": return (await import("@/lib/music/library.server")).likeArtist(userId, body.name, body.on === true);
      case "create": return { lists: await lists.createListOf(userId, lists.newListInput(body)) };
      case "change": return { lists: await lists.changeListOf(userId, lists.changeInput(body)) };
      case "now": return (await import("@/lib/music/now.server")).tellNow(userId, body);
      case "now-ask": return (await import("@/lib/music/now.server")).askNow(userId, body);
      case "mix": return (await import("@/lib/music/dj.server")).djMix(userId, body);
      case "meaning": return (await import("@/lib/music/dj.server")).songMeaning(userId, body);
      case "now-close": return (await import("@/lib/music/now.server")).dropNow(userId, body.device);
      case "scan": return (await import("@/lib/music/library.server")).scanLibrary(userId);
      default: return mobileError(400, "Действие не найдено");
    }
  });
}
