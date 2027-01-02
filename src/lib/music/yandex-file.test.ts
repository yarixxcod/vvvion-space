import assert from "node:assert/strict";
import test from "node:test";
import { codeOf, openFile } from "./yandex-file";

const real = globalThis.fetch;
const answers = (rows: Record<string, () => Response>) => { globalThis.fetch = (async (input: URL) => rows[String(input)]?.() ?? new Response(null, { status: 404 })) as unknown as typeof fetch; };
const go = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
test("a file is followed to a neighbour server of Yandex and nowhere else", async () => {
  try {
    answers({ "https://a.storage.yandex.net/x": go("http://b.storage.yandex.net/y"), "https://b.storage.yandex.net/y": () => new Response("ok"), "https://a.storage.yandex.net/bad": go("https://evil.test/y"), "https://a.storage.yandex.net/in": go("http://127.0.0.1/y"), "https://a.storage.yandex.net/loop": go("/loop") });
    assert.equal(await (await openFile(new URL("https://a.storage.yandex.net/x"), {})).text(), "ok");
    for (const way of ["bad", "in"]) await assert.rejects(openFile(new URL(`https://a.storage.yandex.net/${way}`), {}), /незнакомый/);
    await assert.rejects(openFile(new URL("https://a.storage.yandex.net/loop"), {}), /по кругу/);
  } finally { globalThis.fetch = real; }
});
test("a failure is named without an address", () => {
  const error = Object.assign(new TypeError("fetch failed https://secret.yandex.net/sign"), { cause: { code: "ECONNRESET" } });
  assert.equal(codeOf(error), "TypeError ECONNRESET");
  assert.equal(codeOf(Object.assign(new Error("x"), { status: 400, code: "https://secret/a" })), "Error 400");
});
