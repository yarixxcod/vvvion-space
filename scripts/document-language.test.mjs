import "./alias-register.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { documentHeadLang, explicitLangFromSearch, homeSeo, resolveUiLang } =
  await import("../src/lib/i18n.ts");
const { localeOf, localizedUrl, seoHead } = await import("../src/lib/seo.ts");

test("explicit Russian links override both a saved language and the regional fallback", () => {
  const preferences = [{ id: "__root__\0", routeId: "__root__", loaderData: { savedLang: "kk", defaultLang: "en" } }];
  const explicit = explicitLangFromSearch("?place=disk&lang=ru");
  assert.equal(explicit, "ru");
  assert.equal(resolveUiLang(explicit, "kk", "en"), "ru");
  assert.equal(documentHeadLang(explicit, preferences), "ru");
  assert.equal(documentHeadLang(undefined, preferences), "kk");
  assert.equal(resolveUiLang("de", undefined, "en"), "en");
  assert.equal(resolveUiLang(["ru", "en"], "ru", "en"), "ru");
});

test("SEO uses the UI locale and all alternate links explicitly specify a language", () => {
  const titles = new Set();
  for (const lang of ["ru", "en", "kk"]) {
    const copy = homeSeo(lang);
    titles.add(copy.title);
    const { meta, links } = seoHead(lang, "/", copy.title, copy.description);
    assert.equal(meta.find((item) => item.property === "og:locale")?.content, localeOf(lang));
    assert.equal(meta.find((item) => item.title)?.title, copy.title);
    for (const alternate of ["ru", "en", "kk"]) {
      assert.equal(
        links.find((item) => item.hrefLang === alternate)?.href,
        `https://vvvion.space/?lang=${alternate}`,
      );
    }
    assert.equal(links.find((item) => item.rel === "canonical")?.href, localizedUrl("/", lang));
    assert.equal(links.find((item) => item.hrefLang === "x-default")?.href, "https://vvvion.space/");
  }
  assert.equal(titles.size, 3);
});
