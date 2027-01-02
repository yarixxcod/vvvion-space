import assert from "node:assert/strict";
import test from "node:test";
import { heard, leaving, mayKeep, readKept, wanted, type KeptSong } from "./kept-core.ts";

const song = (src: string, more: Partial<KeptSong> = {}): KeptSong => ({ src, file: "a.mp3", title: "A", artist: "B", times: 1, at: 1, bytes: 0, ...more });
test("only uploaded songs are kept, and only after they were heard more than once or got a heart", () => {
  assert.ok(mayKeep("/api/music/abcd1234") && mayKeep("/api/mega/abcd1234?view=1"));
  for (const src of ["/api/online/123", "/api/podcast/123", "/api/music/../x", "https://a.b/c.mp3", "/api/disk/a?download=1"]) assert.equal(mayKeep(src), false, src);
  const once = heard([], { src: "/api/music/one", file: "1.mp3", title: "One", artist: "" }, 5), twice = heard(once, { src: "/api/music/one", file: "1.mp3", title: "", artist: "" }, 9);
  assert.equal(wanted(once[0]!, false), false);
  assert.equal(wanted(once[0]!, true), true);
  assert.deepEqual([twice.length, twice[0]!.times, twice[0]!.title, wanted(twice[0]!, false)], [1, 2, "One", true]);
  assert.equal(wanted({ ...twice[0]!, bytes: 5 }, true), false);
});
test("the seldom heard leave first when there is no room", () => {
  const rows = [song("/api/music/often", { times: 9, at: 1, bytes: 40 }), song("/api/music/old", { times: 2, at: 2, bytes: 40 }), song("/api/music/new", { times: 2, at: 8, bytes: 40 })];
  assert.deepEqual(leaving(rows, 10, 130), []);
  assert.deepEqual(leaving(rows, 30, 120), ["/api/music/old"]);
  assert.deepEqual(readKept('[{"src":"/api/online/1"},1,null]'), []);
  assert.deepEqual(readKept("broken"), []);
});
