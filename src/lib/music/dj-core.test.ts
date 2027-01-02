import assert from "node:assert/strict";
import { test } from "node:test";
import { readMix, readNamed, shortlist, songSheet } from "./dj-core.ts";

const song = (id: string, artist = "A", genre = "") => ({ src: `/api/music/${id}`, file: `${id}.mp3`, title: id, artist, album: "", genre, seconds: 100 });

test("only songs that exist are taken from the answer of a model, each once and in its order", () => {
  assert.deepEqual(readMix('Вот: {"name":"«Ночь»","songs":[3,1,3,99,"2",0]}', 3), { name: "Ночь", picks: [2, 0, 1] });
  assert.deepEqual(readMix("Послушайте [2, 1]", 2), { name: "", picks: [1, 0] });
  assert.deepEqual(readMix("не знаю", 5), { name: "", picks: [] });
});
test("what the wish names is never left out of a big library, and nothing is there twice", () => {
  const all = Array.from({ length: 900 }, (_, at) => song(`s${at}`, at === 880 ? "Poppy" : "Other"));
  const rows = shortlist(all, "хочу Poppy", all);
  assert.equal(rows[0]!.artist, "Poppy");
  assert.equal(new Set(rows.map((row) => row.src)).size, 350);
});
test("a line of the sheet cannot be torn by a name", () => {
  assert.equal(songSheet([song("one\ntwo", "B|C", "rock")]), "1|B C — one two|rock");
});

test("songs the model names itself are read as names, once each", () => {
  const answer = 'Вот: {"name":"Грусть","find":["Кино — Группа крови","кино — группа крови","без тире", 5, "Jay-Z - 99 Problems"],"songs":[2]}';
  assert.deepEqual(readNamed(answer), [{ artist: "Кино", title: "Группа крови" }, { artist: "Jay-Z", title: "99 Problems" }]);
  assert.deepEqual(readNamed('{"find":["Кино — Пачка сигарет", "Сплин — Выхо'), [{ artist: "Кино", title: "Пачка сигарет" }]);
  assert.deepEqual(readNamed(""), []);
});
