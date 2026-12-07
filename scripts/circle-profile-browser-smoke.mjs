// Circle profile/settings using disposable local data. No provider traffic.
import assert from "node:assert/strict";
// For a local Nitro build, copy pglite.data, pglite.wasm and initdb.wasm from
// node_modules/@electric-sql/pglite/dist into .output/server/_libs first.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "vv-circle-profile-browser-"));
const port = Number(process.env.CIRCLE_PROFILE_SMOKE_PORT || "8879");
const base = `http://127.0.0.1:${port}`;
const secret = "local-circle-profile-browser-fixture-not-for-deployment";
const accounts = ["user"].map(id => ({ id: "circle-profile-" + id, session: randomUUID() }));
const cookieName = "__Host-grok-auth.session_token";
let browser;
let server;

try {
  const pg = new PGlite(data);
  try {
    await pg.exec("create table _migrations(name text primary key, applied_at timestamptz not null default now())");
    for (const name of (await readdir("migrations")).filter((path) => path.endsWith(".sql")).sort()) {
      await pg.transaction(async (tx) => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    for (const { id, session } of accounts) {
      await pg.query(`insert into "user" (id, name, email, "emailVerified") values ($1,'Fixture',$2,true)`, [id, id + "@example.invalid"]);
      await pg.query(`insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ($1,$1,$2,now()+interval '1 hour',now())`, [id, session]);
      await pg.query("insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)", [id]);
    }
  } finally { await pg.close(); }

  const dev = process.argv.includes("--dev");
  const args = dev
    ? ["scripts/with-app-env.mjs", "node_modules/vite/bin/vite.js", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort"]
    : [".output/server/index.mjs"];
  const networkGuard = join(data, "fixture-network.mjs");
  await writeFile(networkGuard, `
    const fetchLocal = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.origin !== ${JSON.stringify(base)}) {
        return Response.json({ fixture: "external request disabled" }, { status: 503 });
      }
      return fetchLocal(input, init);
    };
  `);
  server = spawn(process.execPath, ["--import", networkGuard, ...args], {
    env: {
      PATH: process.env.PATH, HOME: data, DATABASE_URL: "", PGLITE_DATA_DIR: data, PORT: String(port),
      NITRO_PORT: String(port), NITRO_HOST: "127.0.0.1", BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: secret,
      VITE_AUTH_ENABLED: "true", NODE_ENV: dev ? "development" : "production",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 70; i += 1) {
    if (await fetch(base, { signal: AbortSignal.timeout(12_000) }).then((r) => r.ok, () => false)) break;
    if (server.exitCode != null || i === 69) throw new Error("Local app unavailable");
    await delay(500);
  }
  for (const row of [
    { lang: "ru", width: 390, profile: "Мой профиль", title: "Настройки системы", settings: "Настройки", edit: "Редактировать профиль и аккаунт", display: "Сохранить логин", gifts: "Мои подарки", sessions: "Входы", more: "Ещё", studio: "Настройки ИИ-чата", light: "Светлые", ocean: "Океан", tone: "Мелодия", calendar: "Календарь", mute: "Звуки в VVVion", previewTone: "Послушать", orbit: "Орбита", assistant: "Имя ассистента", done: "Готово" },
    { lang: "en", width: 820, profile: "My profile", title: "System settings", settings: "Settings", edit: "Edit profile and account", display: "Save display name", gifts: "My gifts", sessions: "Sessions", more: "More", studio: "AI chat settings", light: "Light", ocean: "Ocean", tone: "Tone", calendar: "Calendar", mute: "Sounds in VVVion", previewTone: "Preview", orbit: "Orbit", assistant: "Assistant name", done: "Done" },
    { lang: "kk", width: 1440, profile: "Менің профилім", title: "Жүйе баптаулары", settings: "Баптаулар", edit: "Профиль мен аккаунтты өңдеу", display: "Атты сақтау", gifts: "Сыйлықтарым", sessions: "Сеанстар", more: "Тағы", studio: "ЖИ чат баптаулары", light: "Жарық", ocean: "Мұхит", tone: "Әуен", calendar: "Күнтізбе", mute: "VVVion дыбыстары", previewTone: "Тыңдау", orbit: "Орбита", assistant: "Көмекшінің аты", done: "Дайын" },
  ]) {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage", ...(process.env.CHROMIUM_SINGLE_PROCESS === "1" ? ["--no-zygote", "--single-process", "--disable-gpu"] : [])] });
    try {
      const context = await browser.newContext({ viewport: { width: row.width, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block" });
      const [account] = accounts;
      const signed = await serializeSignedCookie(cookieName, account.session, secret);
      await context.addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
        domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
      await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const auth = await context.request.get(base + "/api/auth/get-session");
      assert.equal((await auth.json())?.user?.id, account.id);
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      await page.goto(base + "/?place=services&lang=" + row.lang);
      await page.getByRole("button", { name: row.profile, exact: true }).filter({ visible: true }).last().click();
      const profile = page.getByRole("dialog", { name: "Fixture", exact: true });
      await profile.getByRole("heading", { name: "Fixture", exact: true }).waitFor();
      await profile.getByRole("button", { name: row.settings, exact: true }).click();
      const settings = page.getByRole("dialog", { name: row.title, exact: true });
      await settings.getByRole("heading", { name: row.settings, exact: true }).waitFor();
      const bounds = await settings.boundingBox();
      assert.ok(bounds && bounds.width > 0 && bounds.height > 0, "settings panel has a visible frame");
      assert.ok(bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= row.width + 1 && bounds.y + bounds.height <= 845,
        `settings panel fits ${row.width}×844 viewport: ${JSON.stringify(bounds)}`);
      assert.equal(await settings.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, "no horizontal overflow in settings");
      if (process.env.CIRCLE_PROFILE_SMOKE_SCREENSHOT === "1" && row.width >= 800) {
        await page.screenshot({ path: "/tmp/vvvion-account-settings-" + row.width + ".png" });
      }
      if (row.lang === "en") {
        // Changing locale from the same open sheet must immediately relabel it.
        await settings.getByRole("button", { name: "Қазақша", exact: true }).click();
        await page.getByRole("dialog", { name: "Жүйе баптаулары", exact: true }).waitFor();
        await page.getByRole("dialog", { name: "Жүйе баптаулары", exact: true })
          .getByRole("button", { name: "English", exact: true }).click();
        await settings.waitFor();
      }
      const lightGroup = settings.getByRole("button", { name: row.light, exact: true });
      await lightGroup.click();
      const lightOcean = settings.getByRole("button", { name: row.ocean, exact: true });
      await lightOcean.waitFor();
      const preview = lightOcean.locator(".vv-theme-preview[data-preview-mode=light]");
      assert.equal(await preview.count(), 1, "light preview renders before selecting it");
      assert.equal(await lightOcean.getAttribute("aria-pressed"), "false", "browsing does not change theme");
      await lightOcean.click();
      assert.equal(await lightOcean.getAttribute("aria-pressed"), "true", "the chosen color and wallpaper are active");
      assert.equal(await page.locator("html").getAttribute("data-paper"), "ocean");
      assert.equal(await page.locator("html").evaluate(el => el.classList.contains("light")), true);
      const tones = settings.getByRole("group", { name: row.tone, exact: true });
      await tones.waitFor();
      assert.equal(await tones.getByRole("button").count(), 8);
      const orbit = tones.getByRole("button", { name: row.orbit, exact: true });
      await orbit.click();
      assert.equal(await orbit.getAttribute("aria-pressed"), "true");
      const sounds = settings.getByRole("switch", { name: row.mute, exact: true });
      const soundBefore = await sounds.getAttribute("aria-checked");
      await settings.getByRole("button", { name: row.previewTone, exact: true }).click();
      assert.equal(await sounds.getAttribute("aria-checked"), soundBefore, "preview leaves sound preference alone");
      const calendar = settings.getByRole("switch", { name: row.calendar, exact: true });
      await calendar.and(settings.locator('[role=switch]:not([aria-disabled])')).waitFor();
      if (row.lang === "ru") {
        await Promise.all([
          page.waitForResponse(res => res.url().endsWith("/api/push/settings") && res.request().method() === "PUT" && res.ok()),
          calendar.click(),
        ]);
      }
      assert.equal(await calendar.getAttribute("aria-checked"), "false", "calendar preference survives changing device and language");
      assert.equal(await settings.getByRole("textbox", { name: row.assistant }).count(), 0, "no AI controls in System Settings");
      await settings.getByRole("button", { name: row.edit, exact: true }).click();
      await page.getByRole("button", { name: row.display, exact: true }).waitFor();
      await page.getByRole("heading", { name: row.gifts, exact: true }).waitFor();
      await page.getByText(row.sessions, { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Сохранить логин", exact: true }).count(), row.lang === "ru" ? 1 : 0);
      await page.goto(base + "/?lang=" + row.lang);
      const more = page.locator(".app-root header").getByRole("button", { name: row.more, exact: true });
      const studioMenu = page.getByRole("button", { name: row.studio, exact: true });
      // A direct landing on chat may render the button before hydration.
      for (let i = 0; i < 4; i += 1) {
        await more.click();
        if (await studioMenu.waitFor({ timeout: 2_000 }).then(() => true, () => false)) break;
      }
      await studioMenu.click();
      const studio = page.getByRole("dialog", { name: row.studio, exact: true });
      await studio.waitFor();
      const studioBounds = await studio.boundingBox();
      assert.ok(studioBounds && studioBounds.x >= -1 && studioBounds.x + studioBounds.width <= row.width + 1,
        "studio preferences fit the viewport");
      await studio.getByRole("textbox", { name: row.assistant }).waitFor();
      assert.equal(await studio.getByRole("button", { name: row.light, exact: true }).count(), 0, "no global theme control in AI chat settings");
      assert.equal(await studio.getByRole("group", { name: row.tone, exact: true }).count(), 0, "no sound packs in AI chat settings");
      assert.equal(await page.locator("html").getAttribute("data-paper"), "ocean", "wallpaper survives navigation");
      assert.equal(await page.locator("html").evaluate(el => el.classList.contains("light")), true, "light mode survives navigation");
      await studio.getByRole("button", { name: row.done, exact: true }).click();
      await studio.waitFor({ state: "hidden" });
      await more.click();
      await page.getByRole("button", { name: row.title, exact: true }).click();
      await settings.waitFor();
      assert.equal(await settings.getByRole("button", { name: row.ocean, exact: true }).getAttribute("aria-pressed"), "true");
      await page.keyboard.press("Escape");
      await settings.waitFor({ state: "hidden" });

    } finally {
      await browser.close();
      browser = null;
    }
  }
  console.log("Circle profile localization: Circle profile and editor, separated System and AI chat settings with persisted visual theme on mobile/tablet/desktop in RU/EN/KK.");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
