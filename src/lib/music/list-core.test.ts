import assert from "node:assert/strict";
import test from "node:test";
import { listName, listSongs, listSrc } from "./list-core.ts";

test("a playlist keeps only addresses of files, without tokens", () => {
  assert.equal(listSrc("/api/mega/755e26d1-c15b-4e27-a055-02d3d7986dff?view=1&t=secret-token-1234567&r=17"), "/api/mega/755e26d1-c15b-4e27-a055-02d3d7986dff?view=1");
  assert.equal(listSrc("/api/disk/abcdefghijklmnop"), "/api/disk/abcdefghijklmnop");
  for (const src of ["https://example.com/a.mp3", "//example.com/a.mp3", "/api/auth/sign-out", "/api/disk/../auth/x", "/api/disk/a/b", "blob:x", 5, null]) assert.equal(listSrc(src), null);
});

test("songs are trimmed and never repeat", () => {
  const song = { src: "/api/disk/abc", file: "  a \n b.mp3 ", title: "T".repeat(500), artist: 7 };
  assert.deepEqual(listSongs([song, song, { src: "/api/disk/x", file: "" }]), [{ src: "/api/disk/abc", file: "a b.mp3", title: "T".repeat(180), artist: "" }]);
  assert.equal(listName("  Утро \n в дороге "), "Утро в дороге");
});
