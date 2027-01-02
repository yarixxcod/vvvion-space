import assert from "node:assert/strict";
import test from "node:test";
import { HOST } from "./online-hosts";
import { codeOf, openFile } from "./online-file";

const real = globalThis.fetch;
const answers = (rows: Record<string, () => Response>) => { globalThis.fetch = (async (input: URL) => rows[String(input)]?.() ?? new Response(null, { status: 404 })) as unknown as typeof fetch; };
const go = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
test("a file is followed to a neighbour server of the service and nowhere else", async () => {
  try {
    answers({ [`https://a.storage.${HOST}/x`]: go(`http://b.storage.${HOST}/y`), [`https://b.storage.${HOST}/y`]: () => new Response("ok"), [`https://a.storage.${HOST}/bad`]: go("https://evil.test/y"), [`https://a.storage.${HOST}/in`]: go("http://127.0.0.1/y"), [`https://a.storage.${HOST}/loop`]: go("/loop") });
    assert.equal(await (await openFile(new URL(`https://a.storage.${HOST}/x`), {})).text(), "ok");
    for (const way of ["bad", "in"]) await assert.rejects(openFile(new URL(`https://a.storage.${HOST}/${way}`), {}), /незнакомый/);
    await assert.rejects(openFile(new URL(`https://a.storage.${HOST}/loop`), {}), /по кругу/);
  } finally { globalThis.fetch = real; }
});
test("a failure is named without an address", () => {
  const error = Object.assign(new TypeError(`fetch failed https://secret.${HOST}/sign`), { cause: { code: "ECONNRESET" } });
  assert.equal(codeOf(error), "TypeError ECONNRESET");
  assert.equal(codeOf(Object.assign(new Error("x"), { status: 400, code: "https://secret/a" })), "Error 400");
});
