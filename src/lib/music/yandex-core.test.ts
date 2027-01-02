import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listSrc } from "./list-core";
import { bestVariant, bigPicture, withoutDoubles, yandexLink, yandexPicture, yandexSong, yandexSongs } from "./yandex-core";

test("a track becomes a song of our player", () => {
  const song = yandexSong({ id: 101, title: "Маяк", version: "live", durationMs: 200_400, coverUri: "avatars.yandex.net/get-music-content/1/a/%%", artists: [{ name: "Лея" }, { name: "Прибой" }], albums: [{ title: "Берег", year: 2026 }] })!;
  assert.deepEqual({ ...song, art: "" }, { src: "/api/yandex/101", file: "Лея, Прибой - Маяк · live.mp3", title: "Маяк · live", artist: "Лея, Прибой", art: "", seconds: 200, album: "Берег", year: 2026 });
  assert.equal(listSrc(song.src), song.src);
  assert.ok(song.art!.includes(encodeURIComponent("https://avatars.yandex.net/get-music-content/1/a/400x400")));
  assert.equal(yandexSong({ id: "x/../1", title: "A" }), null);
  assert.equal(yandexSong({ id: 1, title: "A", available: false }), null);
  assert.equal(yandexSongs([{ id: 1, title: "A" }, { id: 1, title: "A" }, null]).length, 1);
});
test("pictures and files are taken only from Yandex", () => {
  assert.equal(yandexPicture("evil.test/a/%%"), ""); assert.equal(yandexPicture("avatars.yandex.net.evil.test/%%"), "");
  const want = encodeURIComponent("https://avatars.yandex.net/get-music-content/1/a/400x400");
  for (const uri of ["avatars.yandex.net/get-music-content/1/a/%%", "https://avatars.yandex.net/get-music-content/1/a/%%", "//avatars.yandex.net/get-music-content/1/a/200x200", "avatars.yandex.net/get-music-content/1/a/orig"]) assert.ok(yandexPicture(uri).endsWith(want), uri);
  const now = yandexPicture("music-avatars.music.yandex.net/get-music-content/20164422/17ffc261.a.44731852-1/%%");
  assert.ok(decodeURIComponent(now).endsWith("https://music-avatars.music.yandex.net/get-music-content/20164422/17ffc261.a.44731852-1/400x400")); assert.ok(bigPicture(now).endsWith("1000x1000"));
  assert.equal(yandexPicture("music-avatars.evil.test/a/%%"), "");
  assert.equal(yandexPicture(""), ""); assert.ok(bigPicture(yandexPicture("avatars.yandex.net/a/%%")).endsWith("1000x1000")); assert.equal(bigPicture("/api/music/cover?id=1"), "/api/music/cover?id=1");
  assert.ok(yandexSong({ id: 1, title: "A", albums: [{ coverUri: "avatars.mds.yandex.net/b/%%" }] })?.art);
  assert.ok(yandexLink("https://s1.storage.yandex.net/get-mp3/a/b/c"));
  for (const bad of ["http://s1.storage.yandex.net/a", "https://yandex.net.evil.test/a", "https://evil.test/yandex.net", "https://u@s1.yandex.net/a", "no"]) assert.equal(yandexLink(bad), null, bad);
});
test("the whole song wins over a piece, mp3 over the rest", () => {
  assert.equal(bestVariant([{ codec: "mp3", bitrateInKbps: 320, preview: true }, { codec: "aac", bitrateInKbps: 64 }])?.codec, "aac");
  assert.equal(bestVariant([{ codec: "aac", bitrateInKbps: 256 }, { codec: "mp3", bitrateInKbps: 192 }, { codec: "mp3", bitrateInKbps: 320 }])?.bitrateInKbps, 320);
  assert.equal(bestVariant([]), null);
});
test("a song of the own music is not repeated", () => {
  assert.deepEqual(withoutDoubles([{ title: "Ёлка", artist: "Лея" }], [{ title: "елка", artist: "Лея, Прибой" }, { title: "Маяк", artist: "Лея" }]).map((row) => row.title), ["Маяк"]);
});
test("the account serves only the administrator who connected it, and nothing is stored", () => {
  const server = readFileSync("src/lib/music/yandex.server.ts", "utf8"), route = readFileSync("src/routes/api/yandex/$id.ts", "utf8");
  assert.match(server, /join members m on m\.user_id = y\.user_id and m\.role = 'admin' and m\.banned_at is null where y\.user_id = \$\{userId\}/);
  assert.match(server, /"cache-control": "private, no-store"/);
  assert.match(route, /yandexOn\(user\)/); assert.match(route, /x-vv-stream/);
  for (const name of ["yandexAccount", "yandexBegin", "yandexPoll", "yandexCheck", "yandexChange"]) assert.match(readFileSync("src/lib/music/yandex.ts", "utf8"), new RegExp(`export const ${name} =[\\s\\S]{0,420}?assertAdmin\\(context\\.userId\\)`));
});
