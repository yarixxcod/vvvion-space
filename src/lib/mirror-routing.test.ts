import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import regionalMirror from "../../server/middleware/00-regional-mirror.ts";
import { clientAddress, mirrorAuthRequest, mirrorContext, verifyMirror } from "./mirror-identity.server.ts";
import { regionalDocument } from "./region-routing.ts";
import { observeRegionHold, regionAccessHeld } from "./region-hold.server.ts";
import { mirrorRedirect } from "./site-hosts.ts";
// @ts-expect-error a JS helper of the test scripts
import { testGeoDatabase, testIp } from "../../scripts/geoip-fixture.mjs";

const secret = "test-only-secret-for-regional-mirror";
const url = new URL("https://vvvion.space/?place=disk");
const now = 1_790_000_000_000;
const browser = new Headers({
  "user-agent": "Mozilla/5.0 Chrome/141.0",
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
  accept: "text/html",
});
function signed(target: URL, method = "GET", time = now, nonce = "a".repeat(32)) {
  const host = "rus.vvvion.space";
  const ip = "2001:db8::1";
  const signature = createHmac("sha256", secret).update(JSON.stringify([
    "vvvion-mirror/1.1", String(time), host, method, target.pathname + target.search, nonce, ip, "RU",
  ])).digest("hex");
  const headers = new Headers(browser);
  for (const [key, value] of Object.entries({ host, time: String(time), nonce, signature, ip, country: "RU" })) {
    headers.set("x-vvvion-mirror-" + key, value);
  }
  return { method, headers };
}

const geoDatabase = testGeoDatabase();

test("only genuine signatures for the exact method, target, IP and country confer mirror status", () => {
  assert.equal(verifyMirror(signed(url), url, secret, now)?.ip, "2001:db8::1");
  const changed = new URL(url.origin + "/?place=disk&lang=ru");
  assert.equal(verifyMirror(signed(url), changed, secret, now), undefined);
  const forged = signed(url);
  forged.headers.set("x-vvvion-mirror-country", "DE");
  assert.equal(verifyMirror(forged, url, secret, now), undefined);
  forged.headers.set("x-vvvion-mirror-host", "ru.vvvion.space");
  assert.equal(verifyMirror(forged, url, secret, now), undefined);
  assert.equal(verifyMirror(signed(url, "GET", now - 30_001), url, secret, now), undefined);
  assert.equal(verifyMirror(signed(url, "GET", now + 5_001), url, secret, now), undefined);
});

test("signed context affects validated public origin and IP without rewriting Origin or Referer", async () => {
  const req = new Request("https://vvvion.space/api/auth/sign-in/email", {
    method: "POST", body: "payload",
    headers: { origin: "https://rus.vvvion.space", referer: "https://rus.vvvion.space/login",
      "x-forwarded-for": "192.0.2.5" },
  });
  const reqUrl = new URL(req.url);
  assert.equal(clientAddress(req), "192.0.2.5");
  await mirrorContext.run(verifyMirror(signed(reqUrl, "POST"), reqUrl, secret, now), async () => {
    await Promise.resolve();
    const converted = mirrorAuthRequest(req);
    assert.equal(clientAddress(req), "2001:db8::1");
    assert.equal(converted.url, "https://rus.vvvion.space/api/auth/sign-in/email");
    assert.equal(converted.headers.get("origin"), "https://rus.vvvion.space");
    assert.equal(converted.headers.get("referer"), "https://rus.vvvion.space/login");
    assert.equal(await converted.text(), "payload");
  });
});

test("country selection and browser-only routing exclusions", () => {
  for (const country of ["RU", "KZ", "BY", "AM", "AZ", "KG", "TJ", "UZ", "MD", "TM"]) {
    assert.equal(mirrorRedirect({ enabled: true, country, host: url.host, path: url.pathname + url.search }),
      "https://rus.vvvion.space/?place=disk");
  }
  for (const country of ["DE", "US", ""]) {
    assert.equal(mirrorRedirect({ enabled: true, country, host: url.host }), null);
  }
  assert.equal(mirrorRedirect({ enabled: true, country: "KZ", host: url.host, countries: "DE,RU" }), null);
  assert.equal(regionalDocument("GET", browser, url), true);
  assert.equal(regionalDocument("GET", browser, new URL("/c/services?svc=music&lang=en", url)), true);
  assert.equal(regionalDocument("GET", browser, new URL("/ai-bench?lang=kk", url)), true);
  assert.equal(regionalDocument("GET", browser, new URL("/forge?lang=ru", url)), true);
  assert.equal(regionalDocument("GET", browser, new URL("/forge?secret=sample", url)), false);
  for (const path of ["/api/captcha", "/api/ai-bench", "/auth/popup", "/v1/models", "/api/auth/callback/grok",
    "/api/webhooks/cryptopay/key", "/api/mirror/ready", "/service-worker.js", "/app/a.apk",
    "/app/a.exe", "/app/a.sig", "/?topup=abc", "/?token=abc", "/?install=1&platform=ios"]) {
    assert.equal(regionalDocument("GET", browser, new URL(path, url)), false, path);
  }
  for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(regionalDocument(method, browser, url), false, method);
  }
  assert.equal(regionalDocument("GET", new Headers({ accept: "text/html" }), url), false);
  for (const ua of ["Mozilla/5.0 Googlebot", "Mozilla/5.0 vvvionApp/3.1", "Mozilla/5.0 VVVionDesktop/0.4.2"]) {
    const headers = new Headers(browser);
    headers.set("user-agent", ua);
    assert.equal(regionalDocument("GET", headers, url), false);
  }
});

test("middleware permits signed navigations from a Russian proxy and caches readiness for direct users", async (t) => {
  const old = { ...process.env };
  Object.assign(process.env, {
    MIRROR_PROXY_SECRET: secret, REGIONAL_MIRROR_ENABLED: "true",
    GEO_REDIRECT_ENABLED: "true", ORACLE_GEOIP_DB: geoDatabase,
  });
  t.after(() => {
    for (const key of ["MIRROR_PROXY_SECRET", "REGIONAL_MIRROR_ENABLED", "GEO_REDIRECT_ENABLED", "ORACLE_GEOIP_DB"]) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  const probe = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const view = () => new Response(mirrorContext.getStore()?.host || "direct");
  const through = signed(url, "GET", Date.now());
  through.headers.set("x-vvvion-client-ip", testIp("RU"));
  const hit = await regionalMirror({ url, req: through }, view) as Response;
  assert.equal(await hit.text(), "rus.vvvion.space");
  assert.equal(probe.mock.callCount(), 0);

  for (const country of ["RU", "KZ", "BY", "KG", "UZ", "TJ", "DE", "US", ""]) {
    const headers = new Headers(browser);
    if (country) headers.set("x-vvvion-client-ip", testIp(country));
    const result = await regionalMirror({ url, req: { method: "GET", headers } }, view) as Response;
    assert.equal(result.status, ["RU", "KZ", "BY", "KG", "UZ", "TJ"].includes(country) ? 307 : 200);
    if (result.status === 307) assert.equal(result.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(probe.mock.callCount(), 1);
  const forge = new URL("/forge?lang=kk", url);
  const forgeRequest = { method: "GET", headers: new Headers(browser) };
  forgeRequest.headers.set("x-vvvion-client-ip", testIp("KZ"));
  const forgeRedirect = await regionalMirror({ url: forge, req: forgeRequest }, view) as Response;
  assert.equal(forgeRedirect.status, 307);
  assert.equal(forgeRedirect.headers.get("location"), "https://rus.vvvion.space/forge?lang=kk");
  const forgeMirror = await regionalMirror({ url: forge, req: signed(forge, "GET", Date.now()) }, view) as Response;
  assert.equal(await forgeMirror.text(), "rus.vvvion.space");

  through.headers.set("x-vvvion-mirror-signature", "0".repeat(64));
  const forged = await regionalMirror({ url, req: through }, view) as Response;
  assert.equal(forged.status, 307);
  through.headers.set("cookie", "__Host-vvvion_region=main");
  const manual = await regionalMirror({ url, req: through }, view) as Response;
  assert.equal(manual.status, 307);
  assert.equal(manual.headers.get("location"), "https://rus.vvvion.space/?place=disk");
  assert.match(manual.headers.get("set-cookie") || "", /__Host-vvvion_region_hold=/);
  const oddQuery = await regionalMirror({ url: new URL("/?random=private", url), req: through }, view) as Response;
  assert.equal(oddQuery.status, 307);
  assert.equal(oddQuery.headers.get("location"), "https://rus.vvvion.space/");
  const callback = await regionalMirror({ url: new URL("/?token=private", url), req: through }, view) as Response;
  assert.equal(callback.status, 200);
  const addressBar = new Headers(browser);
  addressBar.set("sec-fetch-site", "none");
  addressBar.set("x-vvvion-client-ip", testIp("KZ"));
  addressBar.set("cookie", "__Host-vvvion_region=main");
  const reset = await regionalMirror({
    url: new URL("https://vvvion.space/?region=auto&place=disk"),
    req: { method: "GET", headers: addressBar },
  }, view) as Response;
  assert.equal(reset.status, 307);
  assert.equal(reset.headers.get("location"), "https://rus.vvvion.space/?place=disk&region=auto");
  assert.match(reset.headers.get("set-cookie") || "", /__Host-vvvion_region=auto;.*Max-Age=0/);

  const mirrorResetUrl = new URL(new URL(reset.headers.get("location")!).search, url.origin);
  const mirrorReset = signed(mirrorResetUrl, "GET", Date.now());
  mirrorReset.headers.set("cookie", "__Host-vvvion_region=mirror");
  const mirrorResetResult = await regionalMirror({ url: mirrorResetUrl, req: mirrorReset }, view) as Response;
  assert.equal(mirrorResetResult.status, 307);
  assert.equal(mirrorResetResult.headers.get("location"), "/?place=disk");
  assert.match(mirrorResetResult.headers.get("set-cookie") || "", /__Host-vvvion_region=auto;.*Max-Age=0/);

  addressBar.set("x-vvvion-client-ip", testIp("DE"));
  const fallback = await regionalMirror({
    url, req: { method: "GET", headers: addressBar },
  }, () => new Response("main", { headers: { "content-type": "text/html", "cache-control": "public" } })) as Response;
  assert.equal(fallback.status, 200);
  assert.equal(fallback.headers.get("cache-control"), "private, no-store");


  const probeUrl = new URL("/api/mirror/ready?probe=mirror%2F1%2B&check=1&check=2", url);
  const check = await regionalMirror({ url: probeUrl, req: signed(probeUrl, "GET", Date.now()) }, view) as Response;
  assert.equal(check.status, 204);
  const write = signed(url, "POST", Date.now(), "b".repeat(32));
  assert.equal((await regionalMirror({ url, req: write }, view) as Response).status, 200);
  assert.equal((await regionalMirror({ url, req: write }, view) as Response).status, 409);
  process.env.REGIONAL_MIRROR_ENABLED = "false";
  const off = await regionalMirror({ url, req: through }, view) as Response;
  assert.equal(await off.text(), "direct");
});

test("Oracle does not trust forwarded hints; missing GeoIP data fails open", async (t) => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = {
    ...process.env, MIRROR_PROXY_SECRET: secret, REGIONAL_MIRROR_ENABLED: "true",
    GEO_REDIRECT_ENABLED: "true", ORACLE_GEOIP_DB: "/nonexistent/vvvion-test.mmdb",
  };
  const headers = new Headers(browser);

  headers.set("x-forwarded-for", "77.88.8.8");
  headers.set("x-vvvion-client-ip", "77.88.8.8");
  const result = await regionalMirror({ url, req: { method: "GET", headers } },
    () => new Response("main", { headers: { "content-type": "text/html" } })) as Response;
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("Oracle redirects eligible browser traffic from CIS IPs only", {
  skip: !process.env.VVVION_TEST_GEOIP_DB,
}, async (t) => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = {
    ...process.env, MIRROR_PROXY_SECRET: secret, REGIONAL_MIRROR_ENABLED: "true",
    GEO_REDIRECT_ENABLED: "true", ORACLE_GEOIP_DB: process.env.VVVION_TEST_GEOIP_DB,
  };
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const view = () => new Response("main", { headers: { "content-type": "text/html" } });
  for (const [ip, status] of [["77.88.8.8", 307], ["185.100.66.1", 307], ["8.8.8.8", 200]] as const) {
    const headers = new Headers(browser);
    headers.set("x-vvvion-client-ip", ip);

    const result = await regionalMirror({ url, req: { method: "GET", headers } }, view) as Response;
    assert.equal(result.status, status);
    if (status === 307) assert.equal(result.headers.get("location"), "https://rus.vvvion.space/?place=disk");
    const callback = new URL("/api/auth/callback/grok", url);
    const untouched = await regionalMirror({ url: callback, req: { method: "GET", headers } }, view) as Response;
    assert.equal(untouched.status, 200);
  }
});

test("regional hold releases after 72 hours of observations, resets on gaps/CIS/unknown", async (t) => {
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = { ...process.env,
    ORACLE_GEOIP_DB: geoDatabase, MIRROR_PROXY_SECRET: secret,
    REGIONAL_MIRROR_ENABLED: "true", GEO_REDIRECT_ENABLED: "true", REGIONAL_COUNTRIES: "KZ,RU",
  };
  const day = 86_400_000;
  const headers = new Headers({ "x-vvvion-client-ip": testIp("KZ") });
  const apply = async (time: number, country: string) => {
    headers.set("x-vvvion-client-ip", testIp(country));
    const reply = await observeRegionHold(headers, time);
    if (reply.setCookie) headers.set("cookie", reply.setCookie.split(";")[0]);
    return reply;
  };
  assert.equal((await apply(now, "KZ")).held, true);
  assert.equal(await regionAccessHeld(headers), true);
  assert.equal((await apply(now, "DE")).held, true);
  assert.equal((await apply(now + day, "DE")).held, true);
  assert.equal((await apply(now + 2 * day, "US")).held, true);
  assert.equal((await apply(now + 3 * day - 1, "DE")).held, true);
  assert.match((await apply(now + 3 * day, "DE")).setCookie || "", /Max-Age=0/);
  assert.equal(await regionAccessHeld(headers), false);

  await apply(now, "RU");
  await apply(now, "DE");
  assert.equal((await apply(now + day + 1, "DE")).held, true);
  assert.equal((await apply(now + 2 * day, "XX")).held, true);
  await apply(now + 2 * day, "DE");
  await apply(now + 3 * day, "DE");
  assert.equal((await apply(now + 4 * day, "DE")).held, true);
  assert.equal((await apply(now + 5 * day, "KZ")).held, true);
  headers.set("x-vvvion-client-ip", testIp("DE"));
  assert.equal(await regionAccessHeld(headers), true);
});
