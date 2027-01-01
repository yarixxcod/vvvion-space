import assert from "node:assert/strict";
import { test } from "node:test";
import { brief, findFace, findReleases, findRoots, findStory, gatherArtist, plainStory } from "./sources.ts";
import { findEntity, foreignAgent, photoAddresses } from "./wiki.ts";

const pic = (hash: string) => `https://cdn-images.dzcdn.net/images/artist/${hash}/500x500-000000-80-0-0.jpg`;
const deezer = { data: [
  { name: "КИНО", nb_fan: 120, nb_album: 1, picture_big: pic("aa"), link: "https://www.deezer.com/artist/1" },
  { name: "Кино", nb_fan: 91_000, nb_album: 34, picture_big: pic("bb"), link: "https://www.deezer.com/artist/2" },
  { name: "Кино и немцы", nb_fan: 5_000_000, nb_album: 3, picture_big: pic("cc"), link: "https://www.deezer.com/artist/3" },
] };
const story = { artists: [{ strArtist: "Кино", strBiographyRU: "Советская рок-группа. ".repeat(80), strBiographyEN: "A band", strGenre: "Rock", strStyle: "Rock", strArtistThumb: "https://r2.theaudiodb.com/images/media/artist/thumb/x.jpg" }] };
const empty = async () => ({ query: { pages: [] } });

test("the namesake with the most listeners is taken, a longer name is not", async () => {
  assert.deepEqual(await findFace("Кино", async () => deezer), { title: "Кино", image: pic("bb"), url: "https://www.deezer.com/artist/2", fans: 91_000, albums: 34, id: "2" });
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
  const other = async (url: string) => (url.includes("/albums") ? { data: [{ title: "Ночь", release_date: "1986-01-01" }, { title: "Группа крови", release_date: "1988-01-05" }, { title: "?", release_date: "0000-00-00" }] } : url.includes("deezer") ? deezer : story);
  const card = await gatherArtist("Кино", { wiki: async () => { throw new Error("offline"); }, other });
  assert.equal(card?.image, pic("bb"));
  assert.equal(card?.fans, 91_000);
  assert.deepEqual(card?.spare, ["https://r2.theaudiodb.com/images/media/artist/thumb/x.jpg"]);
  assert.match(card!.about, /^Советская/);
  assert.deepEqual(card!.releases, [{ title: "Группа крови", year: 1988 }, { title: "Ночь", year: 1986 }]);
  // Wikipedia was silent: nobody may say that the musician is not in the register.
  assert.equal(card!.agent, null);
  assert.equal(await gatherArtist("Никто", { wiki: empty, other: async (url) => (url.includes("deezer") ? { data: [] } : url.includes("musicbrainz") ? { artists: [] } : { artists: null }) }), null);
  await assert.rejects(gatherArtist("Кино", { wiki: async () => { throw new Error("1"); }, other: async () => { throw new Error("2"); } }));
});
test("photos of the new places are allowed to be fetched", () => {
  assert.deepEqual(photoAddresses(pic("bb")), [pic("bb").replace("500x500", "1000x1000"), pic("bb")]);
  assert.equal(photoAddresses("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/500px-X.jpg")[0], "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/960px-X.jpg");
  assert.deepEqual(photoAddresses("https://evil.example/a.jpg"), []);
});
test("the register of foreign agents is known by the category of Wikipedia, and by nothing like it", () => {
  assert.equal(foreignAgent([{ title: "Категория:Рэперы России" }, { title: "Категория:Люди, признанные в России «иностранными агентами»" }]), true);
  assert.equal(foreignAgent([{ title: "Категория:Люди, признанные в России СМИ — «иностранными агентами»" }]), true);
  for (const title of ["Категория:Законодательство России об агентах", "Категория:Иностранные музыканты в России", "Категория:Music agents in Russia"]) assert.equal(foreignAgent([{ title }]), false, title);
  assert.equal(foreignAgent(undefined), false);
});
test("a small musician is told about by Discogs, without its marks; two namesakes are left alone", async () => {
  const id = "11111111-1111-4111-8111-111111111111", row = { id, name: "Прибой", type: "Group", country: "KZ", "life-span": { begin: "2015-03" }, tags: [{ name: "indie rock", count: 2 }] };
  const ask = (artists: unknown[]) => async (url: string) => (url.includes("discogs") ? { profile: "Рок-группа из Актау. Играет с [a=Маяк] на [l123][b]лейбле[/b] у моря." } : url.includes("inc=url-rels") ? { relations: [{ type: "discogs", url: { resource: "https://www.discogs.com/artist/77" } }] } : { artists });
  const found = await findRoots("прибой", ask([row]));
  assert.equal(found?.about, "Рок-группа из Актау. Играет с Маяк на лейбле у моря.");
  assert.deepEqual(found?.origin, { country: "KZ", group: true, since: 2015 });
  assert.equal(found?.url, "https://www.discogs.com/artist/77");
  assert.equal(await findRoots("Прибой", ask([row, { ...row, country: "RU" }])), null);
});
test("dry facts make a line in the language of the person, and nothing is invented", async () => {
  assert.equal(plainStory({ country: "KZ", group: true, since: 2015, first: 2016, last: { title: "Маяк", year: 2025 } }), "Страна: Казахстан. Год основания: 2015. Первый релиз: 2016. Последний релиз: «Маяк», 2025.");
  assert.equal(plainStory({}), "");
  assert.match(plainStory({ group: false, since: 1999 }, "en"), /^Born: 1999\.$/);
  await assert.rejects(findReleases("1", async () => ({ error: 1 })));
});
test("someone without an article under this name is found in Wikidata, a namesake who does not sing is not", async () => {
  const claim = { P434: [{}] };
  const ask = async (url: string) => (url.includes("wbsearchentities") ? { search: [{ id: "Q1" }, { id: "Q2" }] } : url.includes("wbgetentities") ? { entities: { Q1: { labels: { ru: { value: "Прибой" } } }, Q2: { claims: claim, labels: { en: { value: "Priboy" } }, aliases: { ru: [{ value: "Прибой" }] }, descriptions: { ru: { value: "казахстанская рок-группа" } } } } } : { query: { pages: [] } });
  const found = await findEntity("Прибой", ask);
  assert.equal(found?.about, "Казахстанская рок-группа.");
});
