// Run after NITRO_PRESET=node-server VITE_AUTH_ENABLED=true npm run build:web. Uses an isolated DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "admin-audit-browser-"));
const port = Number(process.env.ADMIN_SMOKE_PORT || "8843");
const base = `http://127.0.0.1:${port}`;
const email = "admin@example.invalid";
const secret = "local-admin-browser-fixture-not-for-production";
const token = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
const user = "browser-admin-user";
let browser;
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
    await pg.query(`insert into "user" (id,name,email,"emailVerified") values ($1,'Alice',$2,true),('browser-circle-bob','Bob','bob@example.invalid',true)`, [user, email]);
    await pg.query(`insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('local-test-session',$1,$2,now()+interval '1 hour',now())`, [user, token]);
    await pg.query("insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)", [user]);
    await pg.query("insert into members (user_id,role) values ($1,'admin')", [user]);
    await pg.query(`insert into "user" (id,name,email,"createdAt","emailVerified")
      select 'browser-member-' || i, 'Audit member ' || i, 'audit-' || i || '@example.invalid',
        now() - ((60-i) * interval '1 minute'), true from generate_series(1,60) i`);
    await pg.exec(`insert into support_tickets(id,user_id,category,subject,status)
      values ('support-fixture','browser-member-60','other','Пробное обращение','open')`);
  } finally { await pg.close(); }

  // No production environment, credentials or third-party connections in this fixture.
  const guard = join(data, "loopback-only.cjs");
  await writeFile(guard, `
    const net = require("node:net");
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...args) {
      const opt = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof opt === "object" && opt ? opt.host :
        typeof opt === "number" && typeof args[1] === "string" ? args[1] : undefined;
      if (host && !["localhost", "127.0.0.1", "::1"].includes(host)) {
        throw new Error("Outbound networking is disabled in the admin test.");
      }
      return connect.apply(this, args);
    };
  `);
  server = spawn(process.execPath, ["--require", guard, ".output/server/index.mjs"], {
    env: { PATH: process.env.PATH, DATABASE_URL: "", PGLITE_DATA_DIR: data, PORT: String(port), HOST: "127.0.0.1",
      NITRO_PORT: String(port), NITRO_HOST: "127.0.0.1", BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: secret, VITE_AUTH_ENABLED: "true", NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 30; i++) {
    if (await fetch(base).then(r => r.ok, () => false)) break;
    if (i === 29) throw new Error("Local Nitro app unavailable");
    await delay(500);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "ru-RU" });
  await page.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  // Sign only the random session seeded above with the disposable server's test
  // key. This tests member authorization and never exercises sign-up or CAPTCHA.
  const signed = await serializeSignedCookie(cookieName, token, secret);
  await page.context().addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
    domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.equal((await auth.json())?.user?.id, user, "local fixture authenticates as the seeded admin");
  page.setDefaultTimeout(20_000);
  await page.goto(`${base}/?place=admin&adminTab=people&lang=ru`);
  const current = page.locator("li").filter({ hasText: "audit-60@example.invalid" });
  await current.getByText("audit-60@example.invalid", { exact: true }).waitFor();
  assert.ok(await page.getByText("Страница 1").count());
  await current.getByRole("button", { name: "Сделать админом" }).click();
  const confirm = page.getByRole("dialog", { name: "Выдать права администратора?" });
  await confirm.getByText("Audit member 60 · audit-60@example.invalid", { exact: true }).waitFor();
  assert.equal(await confirm.getByRole("button", { name: "Отмена" }).evaluate((button) => document.activeElement === button), true);
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  await current.getByRole("button", { name: "Сделать админом" }).waitFor();
  await page.getByRole("button", { name: "Дальше", exact: true }).click();
  await page.getByText("Страница 2", { exact: true }).waitFor();
  const panelUrl = (await page.url());
  assert.ok(panelUrl.includes("adminTab=people"));
  await page.getByRole("button", { name: "Поддержка", exact: true }).click();
  await page.waitForURL("**/*adminTab=desk*");
  await page.getByRole("button", { name: "Очередь", exact: true }).click();
  await page.getByRole("button", { name: "Без ответственного", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Поддержка", exact: true, pressed: true }).waitFor();
  if (process.env.ADMIN_SMOKE_SCREENSHOT) await page.screenshot({ path: process.env.ADMIN_SMOKE_SCREENSHOT });
  console.log("Admin smoke: mobile member pagination, target confirmation with cancel/Escape, deep link, real moderation queue");
} finally {
  await browser?.close();
  if (server?.pid) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
  await rm(data, { recursive: true, force: true });
}
