import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
function load(path, imports) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)((id) => imports[id], mod, mod.exports);
  return mod.exports;
}
const links = load("src/lib/chat-links.ts", { "./site-hosts.ts": load("src/lib/site-hosts.ts", {}) });
const meta = load("src/lib/link-preview-meta.ts", { "./chat-links.ts": links });
let calls = 0,
  options;
const { handleLinkPreview } = load("src/lib/link-preview.server.ts", {
  "@/lib/chat-links": links,
  "@/lib/mirror-identity.server": { clientAddress: (req, fallback) => req.headers.get("x-forwarded-for") || fallback },
  "@/lib/link-preview-meta": meta,
  "@/lib/security/net-guard": {
    publicFetch: async (url, init) => {
      calls++;
      options = init;
      if (url.includes("fail")) throw Error("blocked redirect");
      if (url.endsWith("/redirect"))
        return new Response(null, { status: 302, headers: { location: "/final/article" } });
      if (url.endsWith("/final/article"))
        return new Response('<title>Final</title><meta property="og:image" content="thumb.webp">', {
          headers: { "content-type": "text/html" },
        });
      if (url.includes("large"))
        return new Response("x".repeat(350001), { headers: { "content-type": "text/html" } });
      if (url.includes("image"))
        return new Response('<svg onload="bad()"/>', {
          headers: { "content-type": "image/svg+xml" },
        });
      return new Response('<title>Remote site</title><meta name="description" content="Preview">', {
        headers: { "content-type": "text/html" },
      });
    },
  },
});
const request = (url, param = "url") =>
  new Request("https://vvvion.space/api/link-preview?" + param + "=" + encodeURIComponent(url));
test("metadata cached; requests never forward user cookies", async () => {
  let res = await handleLinkPreview(request("https://example.com/page"));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).title, "Remote site");
  const before = calls;
  await handleLinkPreview(request("https://example.com/page"));
  assert.equal(calls, before);
  assert.equal(options.headers.cookie, undefined);
  assert.ok(options.signal);
});
test("invalid schemes, own pages, upstream failures, oversized HTML and SVG rejected", async () => {
  for (const url of ["javascript:alert(1)", "http://example.com", "https://vvvion.space/s/private"])
    assert.equal((await handleLinkPreview(request(url))).status, 400);
  for (const url of ["https://example.com/fail", "https://example.com/large"])
    assert.equal((await handleLinkPreview(request(url))).status, 404);
  assert.equal(
    (await handleLinkPreview(request("https://example.com/image", "image"))).status,
    404,
  );
});
test("relative thumbnail resolves against final redirect destination", async () => {
  const res = await handleLinkPreview(request("https://example.com/redirect"));
  assert.equal((await res.json()).image, "https://example.com/final/thumb.webp");
});
