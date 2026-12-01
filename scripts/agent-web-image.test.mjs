import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const code = ts.transpileModule(readFileSync("src/lib/ai/web-image.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadModule(publicFetch) {
  const module = { exports: {} };
  new Function("require", "module", "exports", code)((id) => {
    if (id === "@/lib/security/net-guard") return { publicFetch };
    if (id === "@/lib/link-preview-meta") {
      return { previewMetadata: () => ({ title: "A meme", image: "https://images.example.org/meme.png" }) };
    }
    throw new Error(`Unexpected import ${id}`);
  }, module, module.exports);
  return module.exports;
}

const load = (publicFetch) => loadModule(publicFetch).findWebImage;

const input = "https://images.example.org/meme.png";
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(30)]);

test("a public image becomes a local storage payload with source attribution", async () => {
  const read = load(async (url, init, options) => {
    assert.equal(url, input);
    assert.equal(options.ipv4Only, true);
    assert.ok(init.signal);
    return new Response(png, { headers: { "content-type": "image/png" } });
  });
  const result = await read({ url: input }, new AbortController().signal);
  assert.deepEqual(result, {
    dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    source: { title: "images.example.org", url: input, snippet: "" },
  });
});

test("a public page can supply an image while remaining the cited source", async () => {
  const page = "https://memes.example.org/post";
  const read = load(async (url) => {
    assert.ok(url === page || url === input);
    return url === page
      ? new Response("<html></html>", { headers: { "content-type": "text/html" } })
      : new Response(png, { headers: { "content-type": "image/png" } });
  });
  const result = await read({ url: page }, new AbortController().signal);
  assert.equal(result.source.url, page);
  assert.equal(result.source.title, "A meme");
});

test("wrong MIME, fake image bytes, oversized responses and insecure redirects are rejected", async () => {
  const signal = new AbortController().signal;
  let retries = 0;
  for (const response of [
    new Response(png, { headers: { "content-type": "image/svg+xml" } }),
    new Response("x".repeat(40), { headers: { "content-type": "image/png" } }),
    new Response(png, { headers: { "content-type": "image/png", "content-length": "4000001" } }),
    Response.redirect("http://images.example.org/meme.png"),
  ]) {
    const read = load(async () => { retries++; return response; });
    assert.equal(await read({ url: input }, signal), null);
  }
  assert.equal(retries, 4);
});

test("Commons images use the Wikimedia thumbnail CDN and cite the file page", async (t) => {
  const thumb = "https://thumb.wikimedia.org/wikipedia/commons/thumb/example.jpg";
  const source = "https://commons.wikimedia.org/wiki/File:Example.jpg";
  const jpeg = Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(30)]);
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.hostname === "commons.wikimedia.org") {
      return Response.json({ query: { pages: [
        { title: "File:Example.jpg", imageinfo: [{ mime: "image/jpeg", thumburl: thumb, descriptionurl: source }] },
      ] } });
    }
    assert.equal(url.href, thumb);
    return new Response(jpeg, { headers: { "content-type": "image/jpeg" } });
  });
  const read = load(() => assert.fail("Commons uses its fixed image hosts"));
  const result = await read({ query: "Example photo" }, new AbortController().signal);
  assert.equal(result.source.url, source);
  assert.match(result.dataUrl, /^data:image\/jpeg;base64,/);
});

test("monitor meme requests use a relevant Imgflip reaction in English and Russian", async (t) => {
  const jpeg = Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(30)]);
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.href, "https://imgflip.com/s/meme/Computer-Guy-Facepalm.jpg");
    return new Response(jpeg, { headers: { "content-type": "image/jpeg" } });
  });
  const read = load(() => assert.fail("The selected reaction uses a fixed image host"));
  for (const query of ["computer monitor not working meme", "монитор не работает помоги с мемом"]) {
    const result = await read({ query }, new AbortController().signal);
    assert.match(result.dataUrl, /^data:image\/jpeg;base64,/);
    assert.equal(result.source.url, "https://imgflip.com/memetemplate/Computer-Guy-Facepalm");
  }
  assert.equal(fetch.mock.callCount(), 2);
});

test("failed searches can retry and Success Kid attaches only once with its source", async (t) => {
  const jpeg = Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(30)]);
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.href === "https://i.imgflip.com/1bhk.jpg") {
      return new Response(jpeg, { headers: { "content-type": "image/jpeg" } });
    }
    return Response.json({ query: { pages: [] } });
  });
  const { createWebImageAttachment } = loadModule(() => assert.fail("Image provider uses fixed hosts"));
  let rendered = 0;
  const invoke = createWebImageAttachment({
    signal: new AbortController().signal,
    attached: () => rendered > 0,
    async attach({ source }) {
      assert.equal(source.url, "https://imgflip.com/memetemplate/Success-Kid");
      rendered++;
    },
  });
  const run = async (query) => JSON.parse(await invoke("send_web_image", { query }));
  assert.match((await run("first search")).error, /не удалось/i);
  assert.match((await run("second search")).error, /не удалось/i);
  assert.match((await run(" SECOND search ")).error, /уже проверен/i);
  assert.equal((await run("success kid victory meme")).attached, true);
  assert.deepEqual(await run("Winner meme template"), { attached: true, alreadyAttached: true });
  assert.equal(rendered, 1);
  assert.equal(fetch.mock.callCount(), 3);
});
