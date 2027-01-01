import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import test from "node:test";
import { Readable } from "node:stream";
import { createHash, randomBytes } from "node:crypto";
import { streamIn, streamedSoFar, StreamBreak } from "../src/lib/files/stream-in.server.ts";
import { Refused, streamOut } from "../src/lib/files/stream-out.ts";

const PART = 100_000;
const sum = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** A disk that writes strictly in order, like the agent of the Megadisk, and a site in front of it. */
async function stand({ size, partFault = () => "", pieceFault = () => "" }) {
  const disk = { bytes: Buffer.alloc(0), most: 0, now: 0, puts: 0 }, id = `t-${randomBytes(4).toString("hex")}`;
  let pieces = 0;
  const open = async () => ({ had: disk.bytes.length, size, part: PART, lanes: 4, async put(at, bytes, turn) {
    disk.now += 1; disk.most = Math.max(disk.most, disk.now);
    try {
      await new Promise((go) => setTimeout(go, 15)); await turn;
      const fault = partFault(++disk.puts);
      if (fault === "no") throw new StreamBreak("Диск не принял кусок");
      if (fault === "full") throw new Error("На сервере диска нет места");
      assert.equal(at, disk.bytes.length, "the disk gets bytes in order");
      disk.bytes = Buffer.concat([disk.bytes, bytes]);
    } finally { disk.now -= 1; }
  } });
  const server = createServer(async (req, res) => {
    const offset = Number(req.headers["x-offset"]), length = Number(req.headers["content-length"]), fault = pieceFault(++pieces);
    if (fault === "cut") { req.once("data", () => setTimeout(() => req.destroy(), 5)); }
    try { const got = await streamIn(id, offset, Readable.toWeb(req), length, open); if (fault === "answer") { req.destroy(); return; } res.writeHead(200).end(String(got)); }
    catch (error) { if (!res.headersSent) res.writeHead(error instanceof StreamBreak || !/нет места/.test(error.message) ? 409 : 507).end(error.message); }
  });
  await new Promise((go) => server.listen(0, "127.0.0.1", go));
  const port = server.address().port;
  const carry = async (piece, offset, on, signal) => { const bytes = Buffer.from(await piece.arrayBuffer()); await new Promise((resolve, reject) => {
    const req = request({ port, method: "POST", signal, headers: { "x-offset": offset, "content-length": bytes.length } }, (res) => { let text = ""; res.on("data", (part) => { text += part; }).on("end", () => (res.statusCode === 200 ? resolve() : reject(new (res.statusCode === 507 ? Refused : Error)(text)))); });
    req.on("error", reject); req.on("finish", () => { on.wire(bytes.length); on.sent(); }); req.end(bytes);
  }); };
  return { disk, carry, have: async () => (await streamedSoFar(id)) ?? disk.bytes.length, close: () => { server.closeAllConnections(); server.close(); } };
}
const real = globalThis.setTimeout;
test.before(() => { globalThis.setTimeout = (run, ms, ...rest) => real(run, ms >= 600 && ms <= 30_000 ? ms / 100 : ms, ...rest); });
test.after(() => { globalThis.setTimeout = real; });

test("a file goes through whole, several parts at a time", async () => {
  const bytes = randomBytes(3_456_789), site = await stand({ size: bytes.length }), ticks = [];
  await streamOut(new Blob([bytes]), { ...site, piece: 700_000, onProgress: (tick) => ticks.push(tick) });
  site.close();
  assert.equal(sum(site.disk.bytes), sum(bytes));
  assert.ok(site.disk.most >= 3, `parts travel together: ${site.disk.most}`);
  assert.equal(ticks.at(-1).ratio, 1);
  assert.ok(ticks.every((tick, at) => !at || tick.loaded >= ticks[at - 1].loaded), "the progress never goes back");
});
test("cut connections, lost answers and a stumbling disk do not spoil the file", async () => {
  const bytes = randomBytes(2_900_001);
  const site = await stand({ size: bytes.length, partFault: (n) => (n === 5 || n === 14 ? "no" : ""), pieceFault: (n) => (n === 2 ? "cut" : n === 5 ? "answer" : "") }), ticks = [];
  await streamOut(new Blob([bytes]), { ...site, piece: 700_000, onProgress: (tick) => ticks.push(tick) });
  site.close();
  assert.equal(sum(site.disk.bytes), sum(bytes));
  assert.ok(ticks.some((tick) => tick.idle), "the waiting is shown");
});
test("a full disk is a final answer, and stopping ends at once", async () => {
  const site = await stand({ size: 900_000, partFault: (n) => (n === 3 ? "full" : "") });
  await assert.rejects(streamOut(new Blob([randomBytes(900_000)]), { ...site, piece: 300_000 }), Refused);
  site.close();
  const other = await stand({ size: 900_000 }), stop = new AbortController();
  await assert.rejects(streamOut(new Blob([randomBytes(900_000)]), { ...other, piece: 300_000, signal: stop.signal, onProgress: (tick) => { if (tick.loaded) stop.abort(); } }), { name: "AbortError" });
  other.close();
});
