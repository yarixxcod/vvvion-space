import assert from "node:assert/strict";
import test from "node:test";
import { chaptersOf, httpsUrl, parseFeed, plainNotes, seconds } from "../src/lib/podcasts/podcast-core.ts";
import { imageMime, isMoving, packTitle } from "../src/lib/social/sticker-packs-core.ts";
import { canonicalSticker, isKnownSticker, isSticker, stickerBody, stickerCode, stickerUrl } from "../src/lib/stickers.ts";

const FEED = `<?xml version="1.0"?><rss><channel><title><![CDATA[Нейросети & шум]]></title><itunes:author>Анна</itunes:author><itunes:image href="http://cdn.example.com/a.jpg?x=1&amp;y=2"/>
<item><title>Агенты &amp; файлы</title><guid>1</guid><enclosure type="audio/mpeg" url="https://cdn.example.com/1.mp3?a=1&amp;b=2"/><itunes:duration>41:20</itunes:duration><pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate>
<description><![CDATA[<p>О выпуске</p><p>00:00 Интро</p><p>(15:40) – Файлы важнее чата</p><ul><li>29:50 Модели</li></ul><script>x()</script>]]></description></item>
<item><title>Без звука</title><enclosure type="video/mp4" url="https://cdn.example.com/1.mp4"/></item></channel></rss>`;

test("a feed gives episodes with sound, notes and chapters", () => {
  const feed = parseFeed(FEED);
  assert.equal(feed.title, "Нейросети & шум");
  assert.equal(feed.image, "https://cdn.example.com/a.jpg?x=1&y=2");
  assert.equal(feed.episodes.length, 1);
  const [episode] = feed.episodes;
  assert.equal(episode.audio, "https://cdn.example.com/1.mp3?a=1&b=2");
  assert.equal(episode.seconds, 2480);
  assert.ok(!episode.notes.includes("x()"));
  assert.deepEqual(chaptersOf(episode.notes, episode.seconds), [{ at: 0, title: "Интро" }, { at: 940, title: "Файлы важнее чата" }, { at: 1790, title: "Модели" }]);
  assert.equal(parseFeed("<html></html>"), null);
});
test("addresses and lengths are taken carefully", () => {
  assert.equal(httpsUrl("javascript:alert(1)"), "");
  assert.equal(httpsUrl("https://user:pass@example.com/"), "");
  assert.equal(seconds("1:02:03"), 3723);
  assert.equal(seconds("abc"), 0);
  assert.equal(plainNotes("a<br>b&#x41;"), "a\nbA");
});
test("own stickers keep their code and stay apart from the built-in ones", () => {
  const code = "u-0123456789abcdef01234567";
  assert.equal(stickerCode(stickerBody(code)), code);
  assert.equal(canonicalSticker(code.toUpperCase()), code);
  assert.equal(stickerUrl(code), "/api/sticker/0123456789abcdef01234567");
  assert.ok(isSticker(code) && !isKnownSticker(code) && isSticker("cosmo-hello") && !isSticker("u-1"));
});
test("a sticker is a PNG or a WebP by its bytes", () => {
  const head = (text, size = 64) => { const out = new Uint8Array(size); out.set([...text].map((char) => char.charCodeAt(0))); return out; };
  const webp = head("RIFF\0\0\0\0WEBPVP8X");
  assert.equal(imageMime(webp), "image/webp");
  assert.equal(isMoving(webp), false);
  webp[20] = 2;
  assert.equal(isMoving(webp), true);
  assert.equal(imageMime(head("<svg xmlns=")), null);
  assert.equal(packTitle("  Мои   коты  "), "Мои коты");
});
