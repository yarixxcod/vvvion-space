import assert from "node:assert/strict";
import test from "node:test";
import { isSiteHost, mirrorRedirect, siteOrigin } from "./site-hosts.ts";

test("the regional mirror is rus.vvvion.space and ru.vvvion.space is not ours", () => {
  assert.equal(isSiteHost("rus.vvvion.space"), true);
  assert.equal(isSiteHost("RUS.vvvion.space:443"), true);
  assert.equal(isSiteHost("vvvion.space"), true);
  assert.equal(isSiteHost("www.vvvion.space"), true);
  assert.equal(isSiteHost("ru.vvvion.space"), false);
  assert.equal(isSiteHost("rus.vvvion.space.evil.com"), false);
  assert.equal(siteOrigin("rus.vvvion.space"), "https://rus.vvvion.space");
  assert.equal(siteOrigin("vvvion.space"), "https://vvvion.space");
  assert.equal(siteOrigin("ru.vvvion.space"), "https://vvvion.space");
});

test("geo redirect stays off until enabled and never points at ru.vvvion.space", () => {
  const path = "/?place=services";
  assert.equal(mirrorRedirect({ enabled: false, country: "RU", host: "vvvion.space", path }), null);
  assert.equal(
    mirrorRedirect({ enabled: true, country: "RU", host: "vvvion.space", path }),
    "https://rus.vvvion.space/?place=services",
  );
  assert.equal(mirrorRedirect({ enabled: true, country: "KZ", host: "vvvion.space", path }), "https://rus.vvvion.space" + path);
  assert.equal(mirrorRedirect({ enabled: true, country: "RU", host: "rus.vvvion.space", path }), null);
  assert.equal(mirrorRedirect({ enabled: true, country: "RU", host: "ru.vvvion.space", path }), null);
  assert.equal(mirrorRedirect({ enabled: true, country: "RU", host: "vvvion.space", path: "//evil.com" }), null);
});
