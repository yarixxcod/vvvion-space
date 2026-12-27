import assert from "node:assert/strict";
import { test } from "node:test";
import { brief, findFace, findStory, gatherArtist } from "./sources.ts";
import { photoAddresses } from "./wiki.ts";

const pic = (hash: string) => `https://cdn-images.dzcdn.net/images/artist/${hash}/500x500-000000-80-0-0.jpg`;
const deezer = { data: [
  { name: "КИНО", nb_fan: 120, nb_album: 1, picture_big: pic("aa"), link: "https://www.deezer.com/artist/1" },
  { name: "Кино", nb_fan: 91_000, nb_album: 34, picture_big: pic("bb"), link: "https://www.deezer.com/artist/2" },
  { name: "Кино и немцы", nb_fan: 5_000_000, nb_album: 3, picture_big: pic("cc"), link: "https://www.deezer.com/artist/3" },
] };
const story = { artists: [{ strArtist: "Кино", strBiographyRU: "Советская рок-группа. ".repeat(80), strBiographyEN: "A band", strGenre: "Rock", strStyle: "Rock", strArtistThumb: "https://r2.theaudiodb.com/images/media/artist/thumb/x.jpg" }] };
const empty = async () => ({ query: { pages: [] } });

test("the namesake with the most listeners is taken, a longer name is not", async () => {
  assert.deepEqual(await findFace("Кино", async () => deezer), { title: "Кино", image: pic("bb"), url: "https://www.deezer.com/artist/2", fans: 91_000, albums: 34 });
  assert.equal(await findFace("Кин", async () => deezer), null);
});
test("the grey silhouette and strange addresses are not photos", async () => {
  const one = (picture_big: string) => findFace("Кино", async () => ({ data: [{ name: "Кино", nb_fan: 1, picture_big }] }));
  assert.equal((await one("https://cdn-images.dzcdn.net/images/artist//500x500-000000-80-0-0.jpg"))?.image, "");
  assert.equal((await one("https://evil.example/a.jpg"))?.image, "");
  assert.equal((await one("http://cdn-images.dzcdn.net/images/artist/a/1.jpg"))?.image, "");
  await assert.rejects(findFace("Кино", async () => ({ error: { code: 4 } })));
});
test("a story is short, whole and in Russian when there is one", async () => {
  const found = await findStory("кино", async () => story);
  assert.ok(found!.about.length <= 900 && found!.about.endsWith("."));
  assert.deepEqual(found!.genres, ["Rock"]);
  assert.equal(brief("Коротко."), "Коротко.");
});
test("one place that answers is enough; silence everywhere is not \"no such musician\"", async () => {
  const other = async (url: string) => (url.includes("deezer") ? deezer : story);
  const card = await gatherArtist("Кино", { wiki: async () => { throw new Error("offline"); }, other });
  assert.equal(card?.image, pic("bb"));
  assert.equal(card?.fans, 91_000);
  assert.deepEqual(card?.spare, ["https://r2.theaudiodb.com/images/media/artist/thumb/x.jpg"]);
  assert.match(card!.about, /^Советская/);
  assert.equal(await gatherArtist("Никто", { wiki: empty, other: async (url) => (url.includes("deezer") ? { data: [] } : { artists: null }) }), null);
  await assert.rejects(gatherArtist("Кино", { wiki: async () => { throw new Error("1"); }, other: async () => { throw new Error("2"); } }));
});
test("photos of the new places are allowed to be fetched", () => {
  assert.deepEqual(photoAddresses(pic("bb")), [pic("bb")]);
  assert.deepEqual(photoAddresses("https://evil.example/a.jpg"), []);
});
