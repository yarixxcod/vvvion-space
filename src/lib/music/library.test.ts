import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLibrary, daily, named, pickSongs, type KnownArtist, type LibraryTrack } from "./library-core.ts";
import { artistKey, findArtist } from "./wiki.ts";

const track = (n: number, artist: string, album = "", genre = ""): LibraryTrack => ({ src: `/api/disk/file-${n}`, file: `${n}.mp3`, title: `Song ${n}`, artist, album, genre, seconds: 100 });
const known: KnownArtist[] = [{ key: "кино", title: "Кино", image: "https://upload.wikimedia.org/a.jpg", genres: ["русский рок", "новая волна"], found: true }];
const tracks = [track(1, "КИНО", "Группа крови"), track(2, "Кино", "Группа крови"), track(3, "Кино feat. Гость", "Группа крови"), track(4, "Miyagi", "", "Hip-Hop"), track(5, "Miyagi & Эндшпиль", "", "Hip-Hop"), track(6, "Miyagi", "", "hip-hop"), track(7, ""), track(8, "Other")];

test("musicians, albums and genres gather by themselves", () => {
  const library = buildLibrary(tracks, known, 4);
  assert.equal(library.left, 4);
  assert.deepEqual(library.artists.slice(0, 2).map((row) => [row.name, row.count, Boolean(row.image)]), [["Кино", 3, true], ["Miyagi", 3, false]]);
  assert.deepEqual(library.albums.map((row) => [row.name, row.count]), [["Группа крови", 3]]);
  assert.deepEqual(library.mixes.map((row) => row.id), ["day", "genre:русский рок", "genre:новая волна", "genre:hip-hop"]);
});
test("a pick returns only its own songs", () => {
  const pick = (what: Parameters<typeof pickSongs>[2]) => pickSongs(tracks, known, what, new Set(["/api/disk/file-1"]), "2026-12-27").map((row) => row.src.slice(-1)).sort().join("");
  assert.equal(pick({ artist: "miyagi" }), "456");
  assert.equal(pick({ mix: "genre:русский рок" }), "123");
  assert.equal(pick({ album: artistKey("Группа крови") }), "123");
  assert.equal(pick({ mix: "day" }), "12345678");
  assert.equal(pick({ mix: "nothing" }), "");
});
test("the mix of the day keeps its order until tomorrow", () => {
  assert.deepEqual(daily(tracks, "a"), daily([...tracks].reverse(), "a"));
  assert.notDeepEqual(daily(tracks, "a"), daily(tracks, "b"));
});
test("a file without tags is named by its file name", () => {
  assert.deepEqual(named({ title: "", artist: "", file: "03. Кино - Перемен.mp3" }), { artist: "Кино", title: "Перемен" });
  assert.deepEqual(named({ title: "", artist: "", file: "запись.mp3" }), { artist: "", title: "запись" });
});
test("only a musician is taken from Wikipedia", async () => {
  const page = (title: string, id: string) => ({ title, extract: `${title} — статья энциклопедии, длинная и подробная.`, fullurl: `https://ru.wikipedia.org/wiki/${id}`, pageprops: { wikibase_item: id }, thumbnail: { source: "https://upload.wikimedia.org/x.jpg" } });
  const asked: string[] = [];
  const found = await findArtist("Кино", async (url) => {
    asked.push(url);
    if (url.includes("wbgetentities")) return url.includes("props=labels") ? { entities: { Q9: { labels: { ru: { value: "русский рок" } } } } }
      : { entities: { Q1: { claims: { P136: [{ mainsnak: { datavalue: { value: { id: "Q7" } } } }] } }, Q2: { claims: { P434: [{}], P136: [{ mainsnak: { datavalue: { value: { id: "Q9" } } } }] } } } };
    return { query: { pages: [page("Кино", "Q1"), page("Кино (группа)", "Q2")] } };
  });
  assert.equal(found?.title, "Кино");
  assert.equal(found?.url, "https://ru.wikipedia.org/wiki/Q2");
  assert.deepEqual(found?.genres, ["русский рок"]);
  assert.ok(asked.every((url) => /^https:\/\/(?:ru\.wikipedia|en\.wikipedia|www\.wikidata)\.org\/w\/api\.php\?/.test(url)));
  assert.equal(await findArtist("Нет такого", async () => ({ query: { pages: [] } })), null);
  await assert.rejects(findArtist("Сеть", async () => { throw new Error("offline"); }));
});
