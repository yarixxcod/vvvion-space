// Requires a local auth-enabled Nitro build. Creates and destroys an isolated DB.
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

const data = await mkdtemp(join(tmpdir(), "circle-wave-browser-"));
const port = Number(process.env.CIRCLE_WAVE_SMOKE_PORT || "8845");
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

  const guard = join(data, "loopback-only.cjs");
  await writeFile(guard, `
    const net = require("node:net");
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...args) {
      const opt = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof opt === "object" && opt ? opt.host :
        typeof opt === "number" && typeof args[1] === "string" ? args[1] : undefined;
      if (host && !["localhost", "127.0.0.1", "::1"].includes(host)) throw Error("Fixture allows only loopback networking.");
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
  assert.equal((await auth.json())?.user?.id, user, "local fixture authenticates as the seeded room member");
  page.setDefaultTimeout(20_000);
  const stream = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/circle-stream");
  await page.goto(`${base}/?place=chat&lang=ru&room=${alpha}`);
  const thread = page.locator("article").filter({ hasText: "Пробное сообщение 130" });
  await thread.getByText("Пробное сообщение 130", { exact: true }).waitFor();
  const response = await stream;
  assert.equal(response.status(), 200);
  assert.match(response.headers()["content-type"], /text\/event-stream/);
  await thread.locator('summary[aria-label="Добавить реакцию"]').click();
  await thread.getByRole("button", { name: "Класс", exact: true }).click();
  await thread.getByRole("button", { name: "Класс · 1", pressed: true }).waitFor();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Поиск по VVVion", exact: true });
  await palette.getByRole("combobox").fill("Пробное сообщение 129");
  await palette.getByText(/Пробное сообщение 129/).waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  await page.reload();
  await thread.getByRole("button", { name: "Класс · 1", pressed: true }).waitFor();
  console.log("Circle wave: authenticated stream, persisted emoji reaction and recent message search on a 390px viewport");
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
