// Circle profile/settings using disposable local data. No provider traffic.
import assert from "node:assert/strict";
// For a local Nitro build, copy pglite.data, pglite.wasm and initdb.wasm from
// node_modules/@electric-sql/pglite/dist into .output/server/_libs first.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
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
  server = spawn(process.execPath, args, {
    env: {
      PATH: process.env.PATH, DATABASE_URL: "", PGLITE_DATA_DIR: data, PORT: String(port),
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
    { lang: "ru", profile: "Мой профиль", title: "Настройки аккаунта", settings: "Настройки", edit: "Редактировать профиль и аккаунт", display: "Сохранить логин", gifts: "Мои подарки", sessions: "Входы" },
    { lang: "en", profile: "My profile", title: "Account settings", settings: "Settings", edit: "Edit profile and account", display: "Save display name", gifts: "My gifts", sessions: "Sessions" },
    { lang: "kk", profile: "Менің профилім", title: "Аккаунт баптаулары", settings: "Баптаулар", edit: "Профиль мен аккаунтты өңдеу", display: "Атты сақтау", gifts: "Сыйлықтарым", sessions: "Сеанстар" },
  ]) {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage", ...(process.env.CHROMIUM_SINGLE_PROCESS === "1" ? ["--no-zygote", "--single-process", "--disable-gpu"] : [])] });
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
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
      await page.locator("header").getByRole("button", { name: row.profile, exact: true }).filter({ visible: true }).last().click();
      const profile = page.getByRole("dialog", { name: "Fixture", exact: true });
      await profile.getByRole("heading", { name: "Fixture", exact: true }).waitFor();
      await profile.getByRole("button", { name: row.settings, exact: true }).click();
      const settings = page.getByRole("dialog", { name: row.title, exact: true });
      await settings.getByRole("heading", { name: row.settings, exact: true }).waitFor();
      if (row.lang === "en") {
        // Changing locale from the same open sheet must immediately relabel it.
        await settings.getByRole("button", { name: "Қазақша", exact: true }).click();
        await page.getByRole("dialog", { name: "Аккаунт баптаулары", exact: true }).waitFor();
        await page.getByRole("dialog", { name: "Аккаунт баптаулары", exact: true })
          .getByRole("button", { name: "English", exact: true }).click();
        await settings.waitFor();
      }
      await settings.getByRole("button", { name: row.edit, exact: true }).click();
      await page.getByRole("button", { name: row.display, exact: true }).waitFor();
      await page.getByRole("heading", { name: row.gifts, exact: true }).waitFor();
      await page.getByText(row.sessions, { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Сохранить логин", exact: true }).count(), row.lang === "ru" ? 1 : 0);
    } finally {
      await browser.close();
      browser = null;
    }
  }
  console.log("Circle profile localization: real mobile Circle profile, settings and editor in RU/EN/KK; switching language in open settings relabels immediately.");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
