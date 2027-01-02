import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HOST } from "./online-hosts";
import { listSrc } from "./list-core";
import { bestVariant, bigPicture, withoutDoubles, onlineLink, onlinePicture, onlineSong, onlineSongs } from "./online-core";

test("a track becomes a song of our player", () => {
  const song = onlineSong({ id: 101, title: "Маяк", version: "live", durationMs: 200_400, coverUri: `avatars.${HOST}/get-music-content/1/a/%%`, artists: [{ name: "Лея" }, { name: "Прибой" }], albums: [{ title: "Берег", year: 2026 }] })!;
  assert.deepEqual({ ...song, art: "" }, { src: "/api/online/101", file: "Лея, Прибой - Маяк · live.mp3", title: "Маяк · live", artist: "Лея, Прибой", art: "", seconds: 200, album: "Берег", year: 2026 });
  assert.equal(listSrc(song.src), song.src);
  assert.ok(song.art!.includes(encodeURIComponent(`https://avatars.${HOST}/get-music-content/1/a/400x400`)));
  assert.equal(onlineSong({ id: "x/../1", title: "A" }), null);
  assert.equal(onlineSong({ id: 1, title: "A", available: false }), null);
  assert.equal(onlineSongs([{ id: 1, title: "A" }, { id: 1, title: "A" }, null]).length, 1);
});
test("pictures and files are taken only from the service", () => {
  assert.equal(onlinePicture("evil.test/a/%%"), ""); assert.equal(onlinePicture(`avatars.${HOST}.evil.test/%%`), "");
  const want = encodeURIComponent(`https://avatars.${HOST}/get-music-content/1/a/400x400`);
  for (const uri of [`avatars.${HOST}/get-music-content/1/a/%%`, `https://avatars.${HOST}/get-music-content/1/a/%%`, `//avatars.${HOST}/get-music-content/1/a/200x200`, `avatars.${HOST}/get-music-content/1/a/orig`]) assert.ok(onlinePicture(uri).endsWith(want), uri);
  const now = onlinePicture(`music-avatars.music.${HOST}/get-music-content/20164422/17ffc261.a.44731852-1/%%`);
  assert.ok(decodeURIComponent(now).endsWith(`https://music-avatars.music.${HOST}/get-music-content/20164422/17ffc261.a.44731852-1/400x400`)); assert.ok(bigPicture(now).endsWith("1000x1000"));
  assert.equal(onlinePicture("music-avatars.evil.test/a/%%"), "");
  assert.equal(onlinePicture(""), ""); assert.ok(bigPicture(onlinePicture(`avatars.${HOST}/a/%%`)).endsWith("1000x1000")); assert.equal(bigPicture("/api/music/cover?id=1"), "/api/music/cover?id=1");
  assert.ok(onlineSong({ id: 1, title: "A", albums: [{ coverUri: `avatars.mds.${HOST}/b/%%` }] })?.art);
  assert.ok(onlineLink(`https://s1.storage.${HOST}/get-mp3/a/b/c`));
  for (const bad of [`http://s1.storage.${HOST}/a`, `https://${HOST}.evil.test/a`, `https://evil.test/${HOST}`, `https://u@s1.${HOST}/a`, "no"]) assert.equal(onlineLink(bad), null, bad);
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
  const server = readFileSync("src/lib/music/online.server.ts", "utf8"), route = readFileSync("src/routes/api/online/$id.ts", "utf8");
  assert.match(server, /join members m on m\.user_id = y\.user_id and m\.role = 'admin' and m\.banned_at is null where y\.user_id = \$\{userId\}/);
  assert.match(server, /"cache-control": "private, no-store"/);
  assert.match(route, /onlineOn\(user\)/); assert.match(route, /x-vv-stream/);
  for (const name of ["onlineAccount", "onlineBegin", "onlinePoll", "onlineCheck", "onlineChange"]) assert.match(readFileSync("src/lib/music/online.ts", "utf8"), new RegExp(`export const ${name} =[\\s\\S]{0,420}?assertAdmin\\(context\\.userId\\)`));
});
