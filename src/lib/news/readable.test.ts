import assert from "node:assert/strict";
import test from "node:test";
import { readArticle } from "./readable.ts";

const long = (n: number) => `Это предложение номер ${n}, в котором достаточно слов, чтобы считаться настоящим текстом статьи, а не подписью.`;
test("the article is taken out of the page, the rest is left", () => {
  const html = `<html><head><title>Сайт</title><meta content="Большая новость &amp; детали" property="og:title"><meta property='og:image' content='http://cdn.test/big.jpg'><meta name="author" content="А. Автор"></head>
  <body><nav><p>${long(90)}</p></nav><div class="menu"><a href="/">${long(91)}</a></div>
  <article><h1>Большая новость &amp; детали</h1><div class="article__text"><img src="/big.jpg?w=5"><p>${long(1)}<p>${long(2)} <a href="x">ссылка</a></p>
  <h2>Что дальше</h2><p>${long(3)}</p><blockquote><p>Цитата &laquo;важная&raquo; из речи</p></blockquote><ul><li>Первый пункт списка</li><li><a href="z">Ссылка на другую новость</a></li></ul>
  <figure><img data-src="//cdn.test/a.webp" src="data:image/gif;base64,x" alt="x"><figcaption>Подпись снимка</figcaption></figure><script>alert(1)</script><p><a href="/other">Читайте также: другая новость</a></p><p>${long(4)}</p></div></article>
  <div class="comments"><p>${long(92)}</p><p>${long(93)}</p></div><footer><p>${long(94)}</p></footer></body></html>`;
  const got = readArticle(html, "https://news.test/a/b")!;
  assert.equal(got.title, "Большая новость & детали"); assert.equal(got.author, "А. Автор"); assert.equal(got.image, "https://cdn.test/big.jpg");
  assert.deepEqual(got.blocks.map((one) => one.kind), ["p", "p", "h", "p", "q", "li", "img", "p"]);
  assert.deepEqual(got.blocks[6], { kind: "img", src: "https://cdn.test/a.webp", text: "Подпись снимка" });
  assert.equal(got.blocks[4]!.text, "Цитата «важная» из речи");
  assert.ok(!JSON.stringify(got).includes("номер 9"));
});
test("text in line breaks and in the data of the page is read too", () => {
  const breaks = readArticle(`<div id="news_text">${long(1)}<br><br>${long(2)}<br><br><b>${long(3)}</b></div>`, "https://a.test/")!;
  assert.equal(breaks.blocks.length, 3);
  const data = readArticle(`<script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","author":[{"name":"Имя"}],"articleBody":"${[1, 2, 3, 4, 5].map(long).join(" ")}"}]}</script><div id=app></div>`, "https://a.test/")!;
  assert.ok(data.blocks.length >= 2 && data.author === "Имя");
  assert.equal(readArticle("<p>Коротко</p>", "https://a.test/"), null);
});
test("a hostile page does not stop the server", () => {
  const started = Date.now();
  for (const page of ["<div ".repeat(60_000), "<a href=".repeat(40_000), "&#".repeat(90_000), "<meta ".repeat(40_000), "<!--".repeat(40_000), `<p>${"слово, ".repeat(300_000)}`, "<div class=x>слово слово слово слово слово слово слово слово слово слово слово ".repeat(8_000)]) { const at = Date.now(); readArticle(page, "https://a.test/"); assert.ok(Date.now() - at < 2_500, `${page.slice(0, 12)}: ${Date.now() - at}`); }
  readArticle(`${"<div>".repeat(30_000)}${long(1)}`.repeat(1), "https://a.test/"); readArticle(`<a ${"\"".repeat(50_001)}`, "https://a.test/"); readArticle("<script>".repeat(20_000), "https://a.test/");
  assert.ok(Date.now() - started < 6_000, `${Date.now() - started} ms`);
});
