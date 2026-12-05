// Requires a local auth-enabled Nitro build. Creates and destroys an isolated DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "circle-audit-browser-"));
const port = Number(process.env.CIRCLE_SMOKE_PORT || "8839");
const base = `http://127.0.0.1:${port}`;
const alpha = "06830df5-4191-4838-81f8-5125ffbef360";
const beta = "d250c37d-2241-4609-b3ac-18372d8c7284";
const email = "alice@example.invalid";
const secret = "local-circle-browser-fixture-not-for-production";
const token = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
const user = "browser-circle-alice";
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
    await pg.query("insert into rooms (id,kind,title,created_by) values ($1,'group','Аудит A',$3),($2,'group','Аудит B',$3)", [alpha, beta, user]);
    await pg.query("insert into room_members (room_id,user_id) values ($1,$3),($1,'browser-circle-bob'),($2,$3),($2,'browser-circle-bob')", [alpha, beta, user]);
    await pg.query(`
      insert into room_messages (id,room_id,user_id,body,created_at)
      select 'm-' || lpad(i::text, 3, '0'),$1,'browser-circle-bob','Пробное сообщение ' || i,'2022-01-02T00:00:00.123456Z'::timestamptz
      from generate_series(1,130) i`, [alpha]);
  } finally { await pg.close(); }

  server = spawn(process.execPath, [".output/server/index.mjs"], {
    env: { ...process.env, DATABASE_URL: "", PGLITE_DATA_DIR: data, PORT: String(port), HOST: "127.0.0.1",
      NITRO_PORT: String(port), NITRO_HOST: "127.0.0.1", BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: secret, VITE_AUTH_ENABLED: "true" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 30; i++) {
    if (await fetch(base).then(r => r.ok, () => false)) break;
    if (i === 29) throw new Error("Local Nitro app unavailable");
    await delay(500);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "ru-RU" });
  await page.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  // Sign only the random session seeded above with the disposable server's test
  // key. This tests member authorization and never exercises sign-up or CAPTCHA.
  const signed = await serializeSignedCookie(cookieName, token, secret);
  await page.context().addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
    domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.equal((await auth.json())?.user?.id, user, "local fixture authenticates as the seeded room member");
  page.setDefaultTimeout(20_000);
  const firstCalls = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.postData()?.includes(alpha)) firstCalls.push(request.url());
  });
  await page.goto(`${base}/?place=chat&lang=ru&room=${alpha}`);
  await page.locator("article").getByText("Пробное сообщение 130", { exact: true }).waitFor();
  const listUrl = firstCalls[0];
  assert.ok(listUrl, "Latest room read uses the local RPC");
  assert.equal(await page.locator("article").getByText("Пробное сообщение 1", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "Показать более ранние сообщения" }).click();
  await page.locator("article").getByText("Пробное сообщение 1", { exact: true }).waitFor();
  assert.equal(await page.locator("article").getByText("Пробное сообщение 130", { exact: true }).count(), 1);

  const composer = page.getByPlaceholder("Сообщение", { exact: true });
  await composer.fill("Черновик только A");
  await page.getByRole("button", { name: /Аудит B/ }).click();
  assert.equal(await composer.inputValue(), "");
  await composer.fill("Черновик только B");
  await page.getByRole("button", { name: /Аудит A/ }).click();
  assert.equal(await composer.inputValue(), "Черновик только A");
  await page.locator("article").getByText("Пробное сообщение 130", { exact: true }).waitFor();
  let transientFailure = false;
  await page.route(listUrl, async route => {
    if (transientFailure) return route.continue();
    transientFailure = true;
    return route.abort("failed");
  });
  await page.getByRole("dialog", { name: "Круг", exact: true }).getByRole("button", { name: "Отправить", exact: true }).click();
  await page.getByText("Отправлено. Переписка обновится после восстановления связи.").waitFor();
  assert.ok(transientFailure);
  assert.equal(await page.locator("article").getByText("Черновик только A", { exact: true }).count(), 1);
  assert.equal(await composer.inputValue(), "", "A read failure must not restore a successfully sent draft");
  await page.reload();
  await page.locator("article").getByText("Черновик только A", { exact: true }).waitFor();
  assert.equal(await page.locator("article").getByText("Черновик только A", { exact: true }).count(), 1);
  assert.equal(await composer.inputValue(), "");
  console.log("Circle browser: newest 120, older cursor, per-room drafts, and no duplicate or restored draft after acknowledged send followed by failed refresh.");
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
