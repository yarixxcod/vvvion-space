// Exercises the real service/navigation with an isolated signed-in session
// and a deterministic catalog. Does not call BenchGecko or any AI provider.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "ai-bench-browser-"));
const port = Number(process.env.AI_BENCH_SMOKE_PORT || "8842");
const base = `http://127.0.0.1:${port}`;
const secret = "local-ai-bench-test-only-not-a-production-secret";
const cookieName = "__Host-grok-auth.session_token";
const token = randomUUID();
const models = [
  { id: "fixture-new", name: "Fixture New", kind: "chat", premium: true, benchSlug: "fixture-new", score: 92, contextWindow: 131072, releaseDate: "2026-09-17", benchmarks: [{ id: "gsm8k", name: "GSM8K", value: 97, unit: "%", sourceUrl: "https://benchgecko.ai/benchmarks" }] },
  { id: "fixture-long", name: "Fixture Long", kind: "chat", premium: false, benchSlug: "fixture-long", score: 83, contextWindow: 250000, benchmarks: [{ id: "gsm8k", name: "GSM8K", value: 88, unit: "%" }, { id: "mt-bench", name: "MT-Bench", value: 7.5, maxScore: 10 }] },
  { id: "fixture-old", name: "Fixture Old", kind: "chat", premium: false, benchSlug: "fixture-old", score: 69, benchmarks: [] },
  { id: "fixture-unknown", name: "Fixture Unknown", kind: "chat", premium: false, benchmarks: [] },
];

async function assertGuestCanBrowse(page, lang) {
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.ok(!(await auth.json())?.user, "public benchmark visitor has no session");

  // Delay the real catalog request so its actual UI stays visible long enough to measure.
  const api = base + "/api/ai-bench";
  let finish;
  const held = new Promise(resolve => { finish = resolve; });
  const defer = async route => { await held; await route.continue(); };
  await page.route(api, defer);
  const response = await page.goto(`${base}/ai-bench?lang=${lang}`);
  try {
    const frame = page.locator('[data-ai-bench] [data-page-loader="section"]');
    const status = frame.getByRole("status");
    await status.waitFor();
    assert.equal(await status.locator(".vv-page-loader__label").innerText(), {
      ru: "Загружаю каталог моделей",
      en: "Loading model catalog",
      kk: "Үлгілер каталогы жүктелуде",
    }[lang]);
    const mark = status.locator(".vv-orbit-mark");
    assert.equal(await mark.getAttribute("aria-hidden"), "true");
    const bounds = await frame.boundingBox();
    const center = await status.boundingBox();
    const optical = await mark.boundingBox();
    const width = page.viewportSize().width;
    assert.equal(Math.round(optical.width), Math.round(Math.min(112, Math.max(80, width * .22))));
    assert.ok(Math.abs(optical.width - optical.height) < 1);
    assert.ok(optical.x >= 0 && optical.x + optical.width <= width + 1);
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - (center.x + center.width / 2)) < 2);
    assert.ok(Math.abs(bounds.y + bounds.height / 2 - (center.y + center.height / 2)) < 2);
    const glint = mark.locator(".vv-orbit-outer");
    assert.equal(await glint.evaluate(el => getComputedStyle(el).animationName), "vv-orbit-turn");
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await glint.evaluate(el => getComputedStyle(el).animationName), "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The 320px case targets the loading state; the pre-existing compare table
    // and the rest of the catalog checks remain at the supported 390px baseline.
    if (width === 320) await page.setViewportSize({ width: 390, height: 840 });
  } finally {
    finish();
    await page.unroute(api, defer);
  }
  assert.equal(response?.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/ai-bench");
  assert.equal(new URL(page.url()).searchParams.get("lang"), lang);
  assert.equal(await page.locator("html").getAttribute("lang"), lang);
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), `https://vvvion.space/ai-bench?lang=${lang}`);
  await page.getByRole("heading", { name: "AI Bench", level: 1 }).waitFor();
  const service = page.locator("[data-ai-bench]");
  const model = service.getByRole("article").filter({ has: page.getByRole("heading", { name: "Fixture New", exact: true }) });
  await model.locator("button").click();
  await service.locator("table").waitFor();
  assert.equal(await service.locator("table thead th").count(), 2);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
}

let server;
try {
  const pg = new PGlite(data);
  try {
    await pg.exec("create table _migrations(name text primary key, applied_at timestamptz not null default now())");
    for (const name of (await readdir("migrations")).filter(path => path.endsWith(".sql")).sort()) {
      await pg.transaction(async tx => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    await pg.exec(`insert into "user" (id,name,email,"emailVerified") values ('bench-browser-user','Fixture','bench@example.invalid',true);
      insert into user_interests (user_id,topics,tone,skipped) values ('bench-browser-user','','clear',true)`);
    for (const model of models) await pg.query(
      "insert into catalog_models (name,display_name,premium_only,base_url,api_key) values ($1,$2,$3,'https://example.invalid/v1','fixture-key-not-a-secret')",
      [model.id, model.name, model.premium],
    );
    await pg.query("insert into image_models (name,display_name,base_url,api_key) values ($1,$2,'https://example.invalid/v1','fixture-key-not-a-secret'),($3,$4,'https://example.invalid/v1','fixture-key-not-a-secret')",
      ["fixture-image-only", "Fixture Image Generator", "fixture-long", "Fixture Alternate Generator"]);
    await pg.query(`insert into "session" (id,"userId",token,"expiresAt","updatedAt")
      values ('bench-browser-session','bench-browser-user',$1,now()+interval '1 hour',now())`, [token]);
  } finally { await pg.close(); }

  const feed = {
    source: "BenchGecko", as_of: "2026-12-07", meta: { page: 1, limit: 200, pages: 1 },
    data: models.filter(m => m.benchSlug).map(m => ({ slug: m.benchSlug, name: m.name, model_type: m.kind,
      avg_score: m.score, context_window: m.contextWindow, release_date: m.releaseDate,
      scores: Object.fromEntries(m.benchmarks.map(b => [b.id, b.value])) })),
  };
  const stub = join(data, "bench-fixture.mjs");
  await writeFile(stub, `
    const request = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.origin === "https://epoch.ai") {
        const entries = {
          "/data/all_ai_models.csv": "Model,Organization,Publication date,Parameters\\nFixture New,Fixture Lab,2026-09-18,2000000",
          "/data/eci_scores.csv": "Model,Display name,model_versions,eci,eci_ci_low,eci_ci_high\\nFixture New,Fixture New,,155,152,158",
        };
        if (!Object.hasOwn(entries, url.pathname)) throw new Error("Unexpected Epoch fixture request");
        return Promise.resolve(new Response(entries[url.pathname], { headers: { "Content-Type": "text/csv" } }));
      }
      if (url.origin === ${JSON.stringify(base)}) return request(input, init);
      if (url.origin !== "https://benchgecko.ai") {
        return Promise.resolve(Response.json({ fixture: "external request disabled" }, { status: 503 }));
      }
      if (url.pathname === "/api/v1/models") return Promise.resolve(Response.json(${JSON.stringify(feed)}));
      if (url.pathname === "/api/v1/benchmarks") return Promise.resolve(Response.json({ data: [
        { slug: "gsm8k", name: "GSM8K", unit: "%", source_url: "https://benchgecko.ai/benchmark/gsm8k" },
        { slug: "mt-bench", name: "MT-Bench", max_score: 10 }
      ] }));
      throw new Error("Unexpected BenchGecko fixture request");
    };
  `);
  server = spawn(process.execPath, ["--import", stub, ".output/server/index.mjs"], {
    env: { PATH: process.env.PATH, HOME: data, NODE_ENV: "production", DATABASE_URL: "", PGLITE_DATA_DIR: data, HOST: "127.0.0.1",
      PORT: String(port), NITRO_PORT: String(port), NITRO_HOST: "127.0.0.1",
      BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: secret, VITE_AUTH_ENABLED: "true" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 40; i++) {
    if (await fetch(base).then(r => r.ok, () => false)) break;
    if (i === 39) throw new Error("Local Nitro fixture unavailable");
    await delay(500);
  }
  const catalog = await fetch(base + "/api/ai-bench");
  assert.equal(catalog.status, 200);
  const publicCatalog = await catalog.json();
  assert.deepEqual(publicCatalog.models.map(({ id }) => id).sort(), models.map(({ id }) => id).sort());
  assert.ok(publicCatalog.models.every(({ kind }) => kind === "chat"));
  assert.equal(publicCatalog.models.find(({ id }) => id === "fixture-long")?.name, "Fixture Long");
  const found = publicCatalog.models.find(row => row.id === "fixture-new");
  assert.equal(found?.score, 92);
  assert.equal(found?.premium, true);
  assert.equal(found?.epoch?.organization, "Fixture Lab");
  assert.equal(found?.epoch?.eci, 155);
  assert.equal(found?.releaseDate, "2026-09-17");
  assert.equal(found?.epoch?.publicationDate, "2026-09-18");
  assert.equal(found?.benchmarks[0]?.sourceUrl, "https://benchgecko.ai/benchmark/gsm8k");
  assert.equal(publicCatalog.models.find(row => row.id === "fixture-unknown")?.score, undefined);
  assert.doesNotMatch(JSON.stringify(publicCatalog), /fixture-key|example.invalid/);
  for (const [width, lang] of [[320, "ru"], [390, "kk"], [820, "en"], [1280, "en"]]) {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage", ...(process.env.CHROMIUM_SINGLE_PROCESS === "1" ? ["--no-zygote", "--single-process", "--disable-gpu"] : [])],
    });
    try {
      const page = await browser.newPage({ viewport: { width, height: 840 }, isMobile: width < 500, hasTouch: width < 500, serviceWorkers: "block" });
      const errors = [];
      page.on("pageerror", e => errors.push({ message: e.message, url: page.url() }));
      await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      await assertGuestCanBrowse(page, lang);
      errors.length = 0;
      const signed = await serializeSignedCookie(cookieName, token, secret);
      await page.context().addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
        domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
      const auth = await page.request.get(base + "/api/auth/get-session");
      assert.equal((await auth.json())?.user?.id, "bench-browser-user");
      await page.goto(`${base}/?place=services&lang=${lang}`);
      await page.waitForFunction(() => Boolean(document.querySelector("[data-services-grid]")));
      // The root document may report a pre-existing recoverable hydration warning
      // before navigation. The new service itself must not introduce one.
      const initialErrors = errors.length;
      const tile = page.getByRole("button", { name: "AI Bench", exact: true });
      await tile.waitFor();
      assert.ok(await tile.locator("img").evaluate(async node => { await node.decode(); return node.naturalWidth > 0; }));
      await tile.click();
      const service = page.locator("[data-ai-bench]");
      await service.locator("h1").waitFor();
      assert.equal(new URL(page.url()).searchParams.get("svc"), "bench");
      const publicLink = new URL(await service.locator('a[href^="/ai-bench"]').getAttribute("href"), base);
      assert.equal(publicLink.pathname, "/ai-bench");
      assert.equal(publicLink.searchParams.get("lang"), lang);
      await service.getByText("Fixture New", { exact: true }).waitFor();
      assert.equal(await service.locator('a[href="https://benchgecko.ai/models"]').count(), 1);
      assert.ok(await service.locator('a[href="https://epoch.ai/data/pcd/documentation"]').count() > 1);
      assert.equal(await service.locator('a[href="https://epoch.ai/eci"]').count(), 1);
      for (const name of ["Fixture New", "Fixture Long", "Fixture Old"]) {
        await service.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) }).locator("button").click();
      }
      assert.equal(await service.locator("table thead th").count(), 4);
      assert.match(await service.locator("table").innerText(), /GSM8K[\s\S]*97%[\s\S]*88%/);
      assert.equal(await service.getByRole("article").filter({ hasText: "Fixture Unknown" }).locator("button").isDisabled(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      await service.getByRole("searchbox").fill("unknown");
      assert.equal(await service.locator("article").count(), 1);
      assert.equal(await service.locator("article h3").innerText(), "Fixture Unknown");
      assert.deepEqual(errors.slice(initialErrors), []);
      assert.ok(errors.slice(0, initialErrors).every(entry => /React error #418.*HTML/.test(entry.message)), JSON.stringify(errors));
    } finally { await browser.close(); }
  }
  console.log("AI Bench browser: public guest route and signed-in service tile/art, RU/EN/KK, 390px/desktop, source, real comparison table, bounded selection and filtering.");
} finally {
  if (server && server.exitCode === null) {
    const ended = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await ended;
  }
  await rm(data, { recursive: true, force: true });
}
