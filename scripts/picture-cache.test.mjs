// Photos are kept by the service worker as they came; what may change or is personal by its nature is not.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const listeners = {};
const kept = new Map();
const store = { match: async (key) => kept.get(key)?.clone(), put: async (key, response) => { kept.set(key, new Response(await response.arrayBuffer(), { headers: response.headers })); }, keys: async () => [...kept.keys()], delete: async (key) => kept.delete(key) };
let asked = 0;
const scope = {
  self: { location: { hostname: "vvvion.space", origin: "https://vvvion.space" }, navigator: {}, addEventListener: (name, fn) => { listeners[name] = fn; } },
  caches: { open: async () => store, keys: async () => [], delete: async () => true }, URL, Headers, Response, Date, Promise, Number, Math, String,
  fetch: async () => { asked += 1; const response = new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg", "content-length": "3", "cache-control": "private, no-store" } }); Object.defineProperty(response, "type", { value: "basic" }); return response; },
};
vm.runInNewContext(readFileSync("public/sw.js", "utf8"), scope);
async function ask(path, destination = "image", range = false) {
  let answer = null;
  listeners.fetch({ request: { method: "GET", url: `https://vvvion.space${path}`, destination, mode: "no-cors", headers: new Headers(range ? { range: "bytes=0-1" } : {}) }, respondWith: (value) => { answer = value; }, waitUntil() {} });
  const response = await answer;
  await new Promise((done) => setTimeout(done, 5));
  return response;
}

test("a photo is asked for once and comes back byte for byte", async () => {
  const path = "/api/circle-file/11111111-1111-4111-8111-111111111111?t=secret";
  await ask(path);
  const again = await ask(path.replace("secret", "other"));
  assert.equal(asked, 1);
  assert.deepEqual([...new Uint8Array(await again.arrayBuffer())], [1, 2, 3]);
  assert.ok([...kept.keys()].every((key) => !key.includes("secret")));
});
test("a face and a cover are kept only under an address with a mark of the version", async () => {
  assert.ok(await ask("/api/avatar/u1?v=1798761600000"));
  assert.ok(await ask("/api/music/cover?track=abc&v=2"));
  assert.equal(await ask("/api/avatar/u1"), null);
  assert.equal(await ask("/api/disk/abc"), null);
});
test("stories, files that are not pictures and parts of a file go past the storage", async () => {
  assert.equal(await ask("/api/circle/story/1"), null);
  assert.equal(await ask("/api/circle-file/abc", "video"), null);
  assert.equal(await ask("/api/circle-file/abc", "image", true), null);
});
