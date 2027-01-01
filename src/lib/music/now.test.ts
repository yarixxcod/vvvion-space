import assert from "node:assert/strict";
import { test } from "node:test";
import { dressed } from "./library-core.ts";
import { artSrc, nowAsk, nowInput, placeNow, queueSongs, taken, wavePick } from "./now-core.ts";

const song = (id: string, artist = "", album = "") => ({ src: `/api/mega/${id}?view=1`, file: `${id}.mp3`, title: id, artist, album, genre: "", seconds: 100 });

test("only files of the site and known stations travel between devices, without tokens", () => {
  const rows = queueSongs([{ src: "/api/mega/one?view=1&t=secret", file: "a.mp3" }, { src: "https://example.com/a.mp3", file: "b.mp3" }, { src: "blob:1", file: "c.mp3" }, { src: "https://radio.plaza.one/mp3", file: "radio" }]);
  assert.deepEqual(rows.map((row) => row.src), ["/api/mega/one?view=1", "https://radio.plaza.one/mp3"]);
  assert.equal(artSrc("https://example.com/x.jpg"), "");
  assert.equal(artSrc("/api/music/cover?id=1&v=2"), "/api/music/cover?id=1&v=2");
  assert.throws(() => nowInput({ device: "x" }));
  assert.equal(nowInput({ device: "device-1", index: -4, at: Number.NaN, mark: "m" }).items, null);
});

test("sound stays on one device until the person presses play on another", () => {
  const phone = { device: "phone-01", playing: true, age: 10_000 };
  assert.equal(taken(phone, { device: "desk-001", begin: false }), true);
  assert.equal(taken(phone, { device: "desk-001", begin: true }), false);
  assert.equal(taken({ ...phone, age: 60_000 }, { device: "desk-001", begin: false }), false);
  assert.equal(taken({ ...phone, playing: false }, { device: "desk-001", begin: false }), false);
  assert.equal(taken(phone, { device: "phone-01", begin: false }), false);
  assert.equal(placeNow({ at: 5_000, length: 100_000, playing: true, age: 3_000 }), 8_000);
  assert.equal(placeNow({ at: 5_000, length: 100_000, playing: true, age: 90_000 }), 5_000);
  assert.equal(placeNow({ at: 99_900, length: 100_000, playing: true, age: 9_000 }), 99_000);
});

test("only known presses go to the device that plays", () => {
  assert.deepEqual(nowAsk({ do: "seek", at: 12_345.6 }), { do: "seek", at: 12_346 });
  assert.throws(() => nowAsk({ do: "delete" }));
  assert.throws(() => nowAsk({ do: "add", items: [{ src: "https://example.com/a.mp3", file: "a" }] }));
  assert.deepEqual(nowAsk({ do: "add", at: 9, items: [{ src: "/api/music/abcdefgh?t=1", file: "a.mp3", title: "A", artist: "B" }] }), { do: "add", at: 1, items: [{ src: "/api/music/abcdefgh", file: "a.mp3", title: "A", artist: "B" }] });
});

test("the wave prefers what is loved, leaves out what was just heard and never repeats a voice when it can", () => {
  const rows = Array.from({ length: 40 }, (_, at) => song(`s${at}`, `Artist ${at % 4}`));
  const none = new Set<string>();
  const picked = wavePick(rows, { liked: none, dear: none, fresh: new Set(rows.slice(0, 10).map((row) => row.src)) }, 16);
  assert.equal(new Set(picked.map((row) => row.src)).size, 16);
  assert.ok(picked.filter((row) => Number(row.title.slice(1)) < 10).length < 5);
  assert.ok(picked.slice(0, 10).every((row, at) => !at || row.artist !== picked[at - 1]!.artist));
});

test("an album wears one cover, a song outside it keeps the album cover as a spare", () => {
  const tracks = [song("lead", "A", "Night"), song("two", "A", "Night"), song("solo", "B")];
  assert.deepEqual(dressed(tracks.slice(0, 2), tracks, { album: "night" }).map((row) => row.art), [tracks[0]!.src, tracks[0]!.src]);
  const all = dressed(tracks, tracks, { all: true }, new Map([[tracks[2]!.src, "/api/music/cover?id=1&v=1"]]));
  assert.deepEqual(all.map((row) => row.spare), [undefined, tracks[0]!.src, "/api/music/cover?id=1&v=1"]);
  assert.ok(all.every((row) => row.art === undefined));
});
