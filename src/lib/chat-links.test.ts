import assert from "node:assert/strict";
import { test } from "node:test";
import { chatFileTarget, chatTarget, textLinks } from "./chat-links.ts";
import { previewMetadata } from "./link-preview-meta.ts";
test("own links stay in this tab; external links always use the warning route", () => {
  for (const raw of ["/s/abc", "https://vvvion.space/s/abc", "https://www.vvvion.space/s/abc", "https://rus.vvvion.space/s/abc"])
    assert.equal(chatTarget(raw)?.href, "/s/abc");
  assert.equal(chatTarget("https://ru.vvvion.space/s/abc")?.internal, false);
  assert.equal(chatTarget("https://vvvion.space.evil.com/secret")?.internal, false);
  assert.equal(
    chatTarget("https://example.com/a?b=2#c")?.href,
    "/out?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D2%23c",
  );
  for (const raw of [
    "javascript:alert(1)",
    "data:text/html,test",
    "https://name:pass@example.com",
    "https://example.com/\n",
  ])
    assert.equal(chatTarget(raw), null);
  assert.equal(chatTarget("http://127.0.0.1:4173/s/abc", "http://127.0.0.1:4173")?.href, "/s/abc");
});
test("extract distinct links and trim punctuation, skip fenced and inline code", () => {
  assert.deepEqual(
    textLinks("Hi https://example.com. [x](https://example.org/path). https://example.com."),
    ["https://example.com", "https://example.org/path"],
  );
  assert.deepEqual(
    textLinks("```plain\nhttps://example.com\n```\n`https://example.org`\nhttps://example.net"),
    ["https://example.net"],
  );
  assert.deepEqual(textLinks("https://example.com/a_(b))."), ["https://example.com/a_(b)"]);
});
test("metadata is plain text, attribute order irrelevant, only safe image URLs", () => {
  assert.deepEqual(
    previewMetadata(
      `<title>Fallback</title><meta content='Cat &amp; moon' property='og:title'><meta name="description" content="Hello &#128049;"><meta property="og:image" content="/cat.webp">`,
      "https://example.com/article",
    ),
    { title: "Cat & moon", description: "Hello 🐱", image: "https://example.com/cat.webp" },
  );
  assert.equal(
    previewMetadata(
      '<title>Site</title><meta property="og:image" content="javascript:alert(1)">',
      "https://example.com",
    ).image,
    undefined,
  );
  assert.equal(previewMetadata("<title>Safe</title>", "https://example.com").image, undefined);
});

test("chat file preview keeps owner and share parameters on built-in file routes", () => {
  const file = chatFileTarget("https://vvvion.space/api/disk/abcdefghijklmnop?c=publicToken123456&dl=1");
  assert.deepEqual(file, {
    src: "/api/disk/abcdefghijklmnop?c=publicToken123456",
    download: "/api/disk/abcdefghijklmnop?c=publicToken123456&dl=1",
  });
  assert.equal(chatFileTarget("https://example.com/api/disk/abcdefghijklmnop"), null);
  assert.equal(chatFileTarget("/api/mega/join"), null);
  assert.deepEqual(chatFileTarget("/api/mega/755e26d1-c15b-4e27-a055-02d3d7986dff"), {
    src: "/api/mega/755e26d1-c15b-4e27-a055-02d3d7986dff?proxy=1",
    download: "/api/mega/755e26d1-c15b-4e27-a055-02d3d7986dff?proxy=1&dl=1",
  });
});
