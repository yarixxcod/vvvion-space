import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";
import { resolve } from "node:path";

const result = await build({
  configFile: false, logLevel: "error", publicDir: false, resolve: { alias: { "@": resolve("src") } },
  build: { write: false, minify: false, ssr: resolve("src/lib/social/circle-upload.ts"), rollupOptions: { output: { format: "es" } } },
  plugins: [{ name: "stub", enforce: "pre", resolveId: (id) => (id === "@/lib/auth/client" || id === "@/lib/image-download" ? `\0${id}` : null), load: (id) => (id.startsWith("\0@") ? "export const getBearerToken=()=>null,rememberImageBlob=()=>{};" : null) }],
});
const code = (Array.isArray(result) ? result[0] : result).output[0].code;
const upload = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

/** A server that keeps pieces in order, and a network that loses what it is told to. */
function network(lose) {
  const seen = { sent: [], pieces: [], finished: 0 };
  globalThis.XMLHttpRequest = class {
    upload = {}; status = 200; responseText = "";
    open() {} setRequestHeader() {} abort() { this.onabort?.(); this.onloadend?.(); }
    send(raw) {
      const body = JSON.parse(raw);
      seen.sent.push(body.op);
      const fate = lose(body, seen);
      setTimeout(() => {
        if (fate === "lost") { this.onerror(); this.onloadend(); return; }
        let reply = { id: "upload-1", messageId: "message-1" };
        if (body.op === "chunk") {
          if (body.index === seen.pieces.length) seen.pieces.push(body.data);
          else if (body.index !== seen.pieces.length - 1 || seen.pieces.at(-1) !== body.data) { this.status = 400; reply = { message: "Кусок файла пришёл не по порядку" }; }
        }
        if (body.op === "finish") seen.finished += 1;
        if (fate === "refused") { this.status = 403; reply = { message: "Нельзя" }; }
        // The server did its part and only the answer was lost.
        if (fate === "answer") { this.onerror(); this.onloadend(); return; }
        this.responseText = JSON.stringify(reply);
        this.onload(); this.onloadend();
      }, 1);
    }
  };
  return seen;
}
const realTimer = globalThis.setTimeout;
test.before(() => { globalThis.setTimeout = (run, ms) => realTimer(run, Math.min(ms, 3)); });
test.after(() => { globalThis.setTimeout = realTimer; });
const file = new File([new Uint8Array(700_000).map((_, i) => i % 251)], "a.bin");

test("lost pieces and lost answers are repeated until the whole file arrives, as one message", async () => {
  const counts = {};
  const ticks = [];
  // Stalls are measured in real time, everything else here is quick.
  const seen = network((body) => { const n = counts[body.op] = (counts[body.op] ?? 0) + 1; return body.op === "chunk" && n === 2 ? "answer" : body.op === "chunk" && n === 4 ? "lost" : body.op === "finish" && n === 1 ? "answer" : ""; });
  globalThis.setTimeout = (run, ms) => (ms >= 40_000 ? 0 : realTimer(run, Math.min(ms, 3)));
  const sent = await upload.uploadCircleFile({ roomId: "room", file, onProgress: (tick) => ticks.push(tick) });
  assert.equal(sent.messageId, "message-1");
  assert.deepEqual(Buffer.concat(seen.pieces.map((piece) => Buffer.from(piece, "base64"))), Buffer.from(await file.arrayBuffer()));
  assert.equal(seen.sent.filter((op) => op === "start").length, 1);
  assert.ok(ticks.some((tick) => tick.idle), "the waiting is shown");
  assert.equal(ticks.at(-1).ratio, 1);
});

test("a refusal is final and the upload is cleaned up", async () => {
  globalThis.setTimeout = (run, ms) => (ms >= 40_000 ? 0 : realTimer(run, Math.min(ms, 3)));
  const seen = network((body) => (body.op === "chunk" ? "refused" : ""));
  await assert.rejects(upload.uploadCircleFile({ roomId: "room", file: new File(["x"], "b.txt") }), /Нельзя/);
  assert.deepEqual(seen.sent, ["start", "chunk", "cancel"]);
});

test("stopping while waiting for the network ends at once", async () => {
  globalThis.setTimeout = (run, ms) => (ms >= 1_000 ? 0 : realTimer(run, ms));
  const seen = network((body) => (body.op === "chunk" ? "lost" : ""));
  const stop = new AbortController();
  const work = upload.uploadCircleFile({ roomId: "room", file: new File(["x"], "c.txt"), signal: stop.signal, onProgress: (tick) => { if (tick.idle) stop.abort(); } });
  await assert.rejects(work, (error) => upload.isCircleUploadCanceled(error));
  assert.equal(seen.finished, 0);
});
