import assert from "node:assert/strict";
import test from "node:test";
import { codeToPk, clipHost, instagramTarget, pkToCode, rewriteInstagram } from "./grab-url.ts";

test("clip links stay on the five sites", () => {
  assert.equal(clipHost("https://youtu.be/dQw4w9WgXcQ"), "youtube");
  assert.equal(clipHost("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "youtube");
  assert.equal(clipHost("https://www.instagram.com/reel/abc/"), "instagram");
  assert.equal(clipHost("https://instagr.am/p/abc/"), "instagram");
  assert.equal(clipHost("https://vm.tiktok.com/Zabc/"), "tiktok");
  assert.equal(clipHost("https://pin.it/abc"), "pinterest");
  assert.equal(clipHost("https://vk.com/video-1_2"), "vk");
  assert.equal(clipHost("https://example.com/watch"), null);
});

test("instagram posts, photos and stories all count", () => {
  assert.deepEqual(instagramTarget("https://www.instagram.com/p/AbC123/"), { kind: "post", code: "AbC123" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/reel/AbC123/?igsh=1"), { kind: "post", code: "AbC123" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/pcloud/p/AbC123/"), { kind: "post", code: "AbC123" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/share/reel/AbC123/"), { kind: "post", code: "AbC123" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/share/p/AbC123/?igsh=1"), { kind: "post", code: "AbC123" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/stories/rina/17890123456789012/"), { kind: "story", user: "rina", id: "17890123456789012" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/stories/rina/"), { kind: "stories", user: "rina" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/stories/highlights/18000111222/"), { kind: "highlight", id: "18000111222" });
  assert.deepEqual(instagramTarget("https://www.instagram.com/rina/?story_media_id=17890123456789012"), { kind: "story", user: "rina", id: "17890123456789012" });
  assert.equal(instagramTarget("https://www.instagram.com/rina/"), null);
  assert.equal(rewriteInstagram("https://www.instagram.com/share/reel/AbC123/"), "https://www.instagram.com/reel/AbC123/");
  assert.equal(rewriteInstagram("https://www.instagram.com/share/p/AbC123/"), "https://www.instagram.com/p/AbC123/");
  assert.equal(pkToCode(codeToPk("aye83DjauH")), "aye83DjauH");
  const token = Buffer.from("highlight:18090946048123978").toString("base64").replace(/=+$/, "");
  assert.equal(token.startsWith("aGlnaGxp"), true);
  assert.deepEqual(instagramTarget(`https://www.instagram.com/s/${token}?igsh=1`), { kind: "highlight", id: "18090946048123978" });
});

import { grabProviderConfig, resolveYoutubeWithProvider } from "./grab-provider.server.ts";

const config = { origin: "https://download.example.org", key: "test-key" };
const source = "https://youtu.be/dQw4w9WgXcQ?si=discard";
function reply(data: unknown, status = 200) {
  return Response.json(data, { status });
}

test("Cobalt requires explicit HTTPS origin and API key", () => {
  const env = {
    VVVION_GRAB_COBALT_URL: "https://download.example.org",
    VVVION_GRAB_COBALT_API_KEY: "test-key",
  };
  assert.deepEqual(grabProviderConfig(env), config);
  assert.equal(grabProviderConfig({ ...env, VVVION_GRAB_COBALT_API_KEY: undefined }), null);
  for (const host of ["http://download.example.org", "https://127.0.0.1", "https://localhost",
    "https://10.0.0.1", "https://download.example.org:8443", "https://download.example.org/path",
    "https://user:pass@download.example.org", "https://download.example.org/?next=foo"]) {
    assert.equal(grabProviderConfig({ ...env, VVVION_GRAB_COBALT_URL: host }), null, host);
  }
});

test("Cobalt gets a canonical single video and applies the selected format", async () => {
  for (const mode of ["video", "small", "audio"] as const) {
    const result = await resolveYoutubeWithProvider(source, mode, undefined, config, async (url, init, opts) => {
      assert.equal(url, "https://download.example.org/");
      assert.equal(new Headers(init?.headers).get("authorization"), "Api-Key test-key");
      assert.equal(opts?.hops, 0);
      assert.deepEqual(opts?.allowHosts, ["download.example.org"]);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      assert.equal(body.downloadMode, mode === "audio" ? "audio" : "auto");
      assert.equal(body.videoQuality, mode === "small" ? "360" : "720");
      assert.equal(body.alwaysProxy, true);
      return reply({ status: "tunnel", url: "https://download.example.org/tunnel?id=test", filename: "My upload.mp3" });
    });
    assert.equal(result.providerHost, "download.example.org");
    assert.equal(result.title, "My upload");
  }
});

test("Cobalt rejects unconfigured calls, redirects, other hosts and oversized responses", async () => {
  let requests = 0;
  await assert.rejects(() => resolveYoutubeWithProvider(source, "video", undefined, null, async () => {
    requests += 1;
    throw new Error("should not call");
  }), /не подключено/);
  assert.equal(requests, 0);
  const cases = [
    reply({ status: "redirect", url: "https://download.example.org/tunnel?id=test" }),
    reply({ status: "tunnel", url: "https://download.example.org.evil.example/tunnel" }),
    reply({ status: "tunnel", url: "https://download.example.org/admin" }),
    reply({ status: "tunnel", url: "https://u:p@download.example.org/tunnel" }),
    new Response(null, { status: 302, headers: { location: "https://example.org/" } }),
    reply({ detail: "x".repeat(40_000) }),
    reply({ error: { message: "sensitive provider response" } }, 429),
  ];
  for (const result of cases) {
    await assert.rejects(() => resolveYoutubeWithProvider(source, "video", undefined, config, async () => result),
      (error: Error) => /сейчас недоступен/.test(error.message) && !error.message.includes("sensitive"));
  }
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(() => resolveYoutubeWithProvider(source, "video", abort.signal, config, async () => {
    throw new Error("should not call");
  }), { name: "AbortError" });
});
