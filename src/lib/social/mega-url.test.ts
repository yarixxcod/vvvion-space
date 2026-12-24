import assert from "node:assert/strict";
import test from "node:test";
import { isPageInstead, megaUrl, nameFromAnswer, sizeFromAnswer } from "./mega-url-core.ts";

test("only plain https links are taken", () => {
  assert.equal(megaUrl(" https://example.com/a.zip#part "), "https://example.com/a.zip");
  for (const bad of ["http://example.com/a", "file:///etc/passwd", "https://user:pass@example.com/a", "example.com/a", "", null]) assert.throws(() => megaUrl(bad));
});

test("the name comes from the answer or the address and keeps its extension", () => {
  const url = "https://example.com/files/%D0%9F%D0%B5%D1%81%D0%BD%D1%8F.mp3?token=1";
  assert.equal(nameFromAnswer(new Headers(), url), "Песня.mp3");
  assert.equal(nameFromAnswer(new Headers({ "content-disposition": "attachment; filename=\"x.bin\"; filename*=UTF-8''%D0%9A%D0%B8%D0%BD%D0%BE.mkv" }), url), "Кино.mkv");
  assert.equal(nameFromAnswer(new Headers({ "content-disposition": "attachment; filename=\"../../etc/pass wd.txt\"" }), url), "pass wd.txt");
  assert.equal(nameFromAnswer(new Headers(), "https://example.com/"), "file");
  const long = nameFromAnswer(new Headers(), `https://example.com/${"a".repeat(200)}.tar.gz`);
  assert.ok(long.length <= 80 && long.endsWith(".gz"));
});

test("size and pages", () => {
  assert.equal(sizeFromAnswer(206, new Headers({ "content-range": "bytes 0-9/500", "content-length": "10" })), 500);
  assert.equal(sizeFromAnswer(200, new Headers({ "content-length": "42" })), 42);
  assert.equal(sizeFromAnswer(200, new Headers()), null);
  assert.equal(sizeFromAnswer(206, new Headers({ "content-range": "bytes 0-9/*" })), null);
  assert.equal(isPageInstead(new Headers({ "content-type": "text/html; charset=utf-8" }), "movie.mkv"), true);
  assert.equal(isPageInstead(new Headers({ "content-type": "text/html" }), "page.html"), false);
});
