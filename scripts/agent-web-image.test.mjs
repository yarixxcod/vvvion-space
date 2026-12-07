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
      return { previewMetadata: (html) => ({ title: "A meme", image: /<meta property="og:image" content="([^"]+)"/i.exec(html)?.[1] }) };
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
      ? new Response(`<meta property="og:image" content="${input}">`, { headers: { "content-type": "text/html" } })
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


test("a selected-engine result may attach an editorial image after earlier results fail", async (t) => {
  const seen = [];
  const searches = [];
  const bad = "https://one.example.org/article";
  const page = "https://two.example.org/article";
  const image = "https://two.example.org/animal.webp";
  const webp = Buffer.concat([Buffer.from("RIFFabcdWEBP"), Buffer.alloc(30)]);
  t.mock.method(globalThis, "fetch", async () => assert.fail("No hidden search engines"));
  const read = load(async (url, init, opts) => {
    seen.push(url);
    assert.ok(init.signal);
    assert.equal(opts.hops, 0);
    if (url === bad) return new Response("blocked", { status: 403, headers: { "content-type": "text/html" } });
    if (url === page) return new Response(
      `<meta property="og:image" content="https://two.example.org/header-logo.png"><article>
      <script>"<figure><img src='/ignored.webp'></figure>"</script>
      <figure><img src="/avatar.png" width="40" height="40"></figure>
      <figure><img data-src="/animal.webp" src="/placeholder.svg" width="640" height="400"></figure>
      </article>${" ".repeat(230000)}`,
      { headers: { "content-length": "232000", "content-type": "text/html" } },
    );
    assert.equal(url, image);
    return new Response(webp, { headers: { "content-type": "image/webp" } });
  });
  const result = await read({ query: "ugly animal photo" }, new AbortController().signal, async (query, signal) => {
    assert.ok(signal);
    searches.push(query);
    return [
      { title: "Blocked", url: bad, snippet: "" },
      { title: "Animal article", url: page, snippet: "Description", engine: "duck" },
    ];
  });
  assert.deepEqual(searches, ["ugly animal photo"]);
  assert.deepEqual(seen, [bad, page, image]);
  assert.deepEqual(result.source, { title: "Animal article", url: page, snippet: "Description", engine: "duck" });
  assert.match(result.dataUrl, /^data:image\/webp;base64,/);
});

test("failed selected searches can be retried; one image is attached and no fallback is made", async (t) => {
  t.mock.method(globalThis, "fetch", async () => assert.fail("No secondary provider"));
  const { createWebImageAttachment } = loadModule(async (url) => {
    assert.equal(url, input);
    return new Response(png, { headers: { "content-type": "image/png" } });
  });
  let rendered = 0;
  const queries = [];
  const invoke = createWebImageAttachment({
    signal: new AbortController().signal,
    attached: () => rendered > 0,
    async attach({ source }) {
      assert.equal(source.url, input);
      rendered++;
    },
    async search(query) {
      queries.push(query);
      return query === "specific animal" ? [{ title: "A photo", url: input, snippet: "" }] : [];
    },
  });
  const run = async (query) => JSON.parse(await invoke("send_web_image", { query }));
  assert.match((await run("first search")).error, /не удалось/i);
  assert.match((await run("second search")).error, /не удалось/i);
  assert.match((await run(" SECOND search ")).error, /уже проверен/i);
  assert.equal((await run("specific animal")).attached, true);
  assert.deepEqual(await run("anything else"), { attached: true, alreadyAttached: true });
  assert.equal(rendered, 1);
  assert.deepEqual(queries, ["first search", "second search", "specific animal"]);
});

test("no selected search adapter means no implicit search", async (t) => {
  t.mock.method(globalThis, "fetch", async () => assert.fail("No search provider should be guessed"));
  const read = load(async () => assert.fail("No candidate should be fetched"));
  assert.equal(await read({ query: "photo request" }, new AbortController().signal), null);
});

test("caller cancellation ends before a later result can be downloaded or attached", async () => {
  const controller = new AbortController();
  const read = load(async () => assert.fail("No result should be downloaded after cancellation"));
  const result = await read({ query: "animal photo" }, controller.signal, async (_query, signal) => {
    assert.equal(signal.aborted, false);
    controller.abort();
    assert.equal(signal.aborted, true);
    return [{ title: "Not reached", url: input, snippet: "" }];
  });
  assert.equal(result, null);
});

test("retries a catalog-only selected-engine result and attaches the matching JSON-LD product", async (t) => {
  const catalog = "https://shop.example.org/catalog";
  const page = "https://shop.example.org/product/fictionitem";
  const photo = "https://cdn.example.org/fictionitem-detail.png";
  const queries = [];
  const seen = [];
  t.mock.method(globalThis, "fetch", async () => assert.fail("No secondary provider"));
  const read = load(async url => {
    seen.push(url);
    if (url === page) return new Response(
      `<meta property="og:image" content="/no-image.png">
      <script type="application/ld+json">
      {"@graph":[
        {"@type":"Product","name":"DifferentItem","image":"/different.png"},
        {"@type":"Product","name":"FictionItem drops 0.05%","image":"/wrong-form.png"},
        {"@type":"Product","name":"FictionItem spray 0.025%","image":"/wrong-strength.png"},
        {"@type":"https://schema.org/Product","name":"FictionItem spray 0,05%","image":[
          "/placeholder-product.png",{"@type":"ImageObject","contentUrl":"${photo}"}]}
      ]}</script>`,
      { headers: { "content-type": "text/html" } },
    );
    assert.equal(url, photo);
    return new Response(png, { headers: { "content-type": "image/png" } });
  });
  const result = await read({ query: "FictionItem spray 0.05% product photo Almaty" }, new AbortController().signal, async query => {
    queries.push(query);
    return queries.length === 1
      ? [{ title: "Catalog — Shop", url: catalog, snippet: "", engine: "tinyfish" },
         { title: "Catalog — Shop", url: catalog + "/?utm_source=affiliate", snippet: "", engine: "tinyfish" }]
      : [{ title: "FictionItem", url: page, snippet: "", engine: "tinyfish" }];
  });
  assert.deepEqual(queries, ["FictionItem spray 0.05% product photo Almaty", "FictionItem spray 0.05% product photo Almaty close-up image"]);
  assert.deepEqual(seen, [page, photo]);
  assert.equal(result.source.url, page);
  assert.equal(result.source.engine, "tinyfish");
});

test("refuses an unrelated product and a generic fallback even if the page advertises a large image", async () => {
  const page = "https://shop.example.org/product/different";
  const visited = [];
  const read = load(async url => {
    visited.push(url);
    assert.equal(url, page);
    return new Response(
      '<meta property="og:image" content="https://cdn.example.org/large.png"><script type="application/ld+json">{"@type":"Product","name":"DifferentItem","image":"https://cdn.example.org/large.png"}</script>',
      { headers: { "content-type": "text/html" } },
    );
  });
  assert.equal(await read({ query: "FictionItem product photo" }, new AbortController().signal, async () => [
    { title: "DifferentItem", url: page, snippet: "", engine: "tinyfish" },
    { title: "DifferentItem", url: page + "/?utm_source=repeat", snippet: "", engine: "tinyfish" },
  ]), null);
  assert.deepEqual(visited, [page]);
});

test("a matching product with only a placeholder never presents it as a real photo", async () => {
  const page = "https://shop.example.org/product/fictionitem";
  const read = load(async url => {
    assert.equal(url, page);
    return new Response(
      '<meta property="og:image" content="https://cdn.example.org/no-image.png"><script type="application/ld+json">{"@type":"Product","name":"FictionItem","image":"https://cdn.example.org/default-image.png"}</script>',
      { headers: { "content-type": "text/html" } },
    );
  });
  assert.equal(await read({ query: "FictionItem product photo" }, new AbortController().signal, async () => [
    { title: "FictionItem", url: page, snippet: "", engine: "tinyfish" },
  ]), null);
});

test("confirmed empty search is refined once; an unavailable engine is not retried", async () => {
  const read = load(async () => assert.fail("No page to fetch"));
  for (const status of ["empty", "unavailable"]) {
    const queries = [];
    assert.equal(await read({ query: "illustration of a pangolin" }, new AbortController().signal, async query => {
      queries.push(query);
      return { sources: [], status };
    }), null);
    assert.equal(queries.length, status === "empty" ? 2 : 1);
  }
});

test("Europharma-style typed Drug detail limits photos to its full-size gallery", async () => {
  const page = "https://shop.example.org/product/test";
  const photo = "https://cdn.example.org/cache/product/13920/x800_package.png";
  const seen = [];
  const read = load(async url => {
    seen.push(url);
    if (url === page) return new Response(`<script type="application/ld+json">
      {"@type":["Drug"],"name":"Фикционал, 0,05%, 10 мл спрей","activeIngredient":"Оксиметазолин"}
      </script><ul id="myGalleryID"><li data-thumb="/tile.png" data-src="${photo}">
      <img src="/small.png"></li></ul><img class="analog-product__img" src="/wrong-variant.png">`,
    { headers: { "content-type": "text/html" } });
    assert.equal(url, photo);
    return new Response(png, { headers: { "content-type": "image/png" } });
  });
  const result = await read({ query: "Oxymetazoline nasal spray 0.05% 10 ml product photo" },
    new AbortController().signal, async () => [{ title: "Fixture", url: page, snippet: "" }]);
  assert.equal(result.source.url, page);
  assert.deepEqual(seen, [page, photo]);
});
