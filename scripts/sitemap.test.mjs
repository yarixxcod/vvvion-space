import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { sitemap } from "./sitemap.mjs";

test("the site map has every section and topic in all three languages", () => {
  const map = sitemap();
  for (const path of ["/", "/about", "/c/shop", "/c/messages", "/ai/telegram"]) for (const lang of ["ru", "en", "kk"]) assert.ok(map.includes(`<loc>https://vvvion.space${path}?lang=${lang}</loc>`), `${path} ${lang}`);
  assert.ok(map.includes("<loc>https://vvvion.space/legal</loc>"));
  assert.equal(readFileSync(new URL("../public/sitemap.xml", import.meta.url), "utf8"), map, "run node scripts/sitemap.mjs");
});
