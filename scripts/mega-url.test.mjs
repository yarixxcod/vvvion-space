import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

const root = pathToFileURL(process.cwd() + "/src/").href;
const state = (globalThis.__megaUrl = { answers: [], asked: [], stored: null, calls: [], taken: [], slow: null });
const mock = (code) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/db") return mock("export const getSql=async()=>async()=>globalThis.__megaUrl.taken.map(name=>({name}));");
    if (specifier === "@/lib/security/net-guard") return mock("export const publicFetch=async(url,init)=>{const s=globalThis.__megaUrl;s.asked.push(init.headers);return s.answers.shift()(init);};");
    if (specifier === "./mega" && context.parentURL?.includes("mega-url.server")) return mock(`const s=globalThis.__megaUrl;
      export const beginMegaUpload=async(user,name,folder,mime,size)=>{s.stored={name,mime,size,bytes:new Uint8Array(size)};s.calls.push("begin");return "file";};
      export const writeMegaChunk=async(user,id,offset,bytes)=>{if(s.slow)await s.slow;s.stored.bytes.set(bytes,offset);s.calls.push("write "+offset+" "+bytes.length);};
      export const finishMegaUpload=async()=>{s.calls.push("finish");};export const cancelMegaUpload=async()=>{s.calls.push("cancel");};`);
    if (specifier.startsWith("./") && context.parentURL?.startsWith(root) && !/\.\w+$/.test(specifier)) return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { startUrlJob, listUrlJobs, stopUrlJob } = await import("../src/lib/social/mega-url.server.ts");
const SIZE = 4_000_000;
const data = Uint8Array.from({ length: SIZE }, (_, i) => (i * 31) % 251);
const reset = () => Object.assign(state, { answers: [], asked: [], stored: null, calls: [], taken: [], slow: null });
/** Sends `data` from `from` and breaks the connection at `until`. */
const part = (from, until = SIZE, headers = {}) => () => {
  let at = from;
  return new Response(new ReadableStream({
    pull(out) {
      if (at < until) { out.enqueue(data.slice(at, Math.min(until, at + 70_000))); at += 70_000; }
      else if (until < SIZE) out.error(new Error("socket hang up"));
      else out.close();
    },
  }), { status: 206, headers: { "content-range": `bytes ${from}-${SIZE - 1}/${SIZE}`, "content-type": "video/mp4; x=1", etag: '"v1"', ...headers } });
};
const settled = async (user) => { for (let i = 0; i < 400; i += 1) { const [job] = listUrlJobs(user); if (!job || job.state !== "run") return job; await new Promise((resolve) => setTimeout(resolve, 20)); } throw new Error("still running"); };

test("a file arrives whole and goes on after a break", async () => {
  reset();
  state.taken = ["film.mp4"];
  let held = 0;
  state.answers = [part(0, 2_100_000), (init) => { held = Number(/bytes=(\d+)-/.exec(init.headers.range)[1]); return part(held)(); }];
  await startUrlJob("a", "https://example.com/film.mp4", null);
  const job = await settled("a");
  assert.deepEqual([job.state, job.name, job.done], ["ok", "film (1).mp4", SIZE]);
  assert.ok(held > 0 && held <= 2_100_000);
  assert.equal(state.asked[1]["if-range"], '"v1"');
  assert.ok(Buffer.from(state.stored.bytes).equals(Buffer.from(data)));
  assert.equal(state.stored.mime, "video/mp4");
  assert.equal(state.calls.at(-1), "finish");
});

test("a page, an unknown size and a failure never start an upload", async () => {
  for (const [answer, words] of [
    [() => new Response("<html>", { headers: { "content-type": "text/html", "content-length": "6" } }), /страница/],
    [() => new Response("abc", { headers: { "content-type": "video/mp4" } }), /размер/],
    [() => new Response("no", { status: 404 }), /404/],
    [() => new Response(null, { status: 206, headers: { "content-range": "bytes 0-1/3000000000" } }), /2 ГБ/],
  ]) {
    reset();
    state.answers = [answer];
    await assert.rejects(startUrlJob("b", "https://example.com/film.mp4", null), words);
    assert.deepEqual(state.calls, []);
    assert.deepEqual(listUrlJobs("b"), []);
  }
});

test("cancel removes the unfinished part, and only its owner can do it", async () => {
  reset();
  let go;
  state.slow = new Promise((resolve) => { go = resolve; });
  state.answers = [part(0)];
  await startUrlJob("c", "https://example.com/film.mp4", null);
  const [job] = listUrlJobs("c");
  stopUrlJob("someone", job.id);
  assert.equal(listUrlJobs("someone").length, 0);
  stopUrlJob("c", job.id);
  go();
  assert.equal(await settled("c"), undefined);
  assert.equal(state.calls.at(-1), "cancel");
  assert.ok(!state.calls.includes("finish"));
});
