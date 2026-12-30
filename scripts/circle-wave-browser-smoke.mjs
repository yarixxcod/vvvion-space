// Requires a local auth-enabled Nitro build. Creates and destroys an isolated DB.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { serializeSignedCookie } from "better-call";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright";

const data = await mkdtemp(join(tmpdir(), "circle-wave-browser-"));
const port = Number(process.env.CIRCLE_WAVE_SMOKE_PORT || "8845");
const base = `http://127.0.0.1:${port}`;
const alpha = "06830df5-4191-4838-81f8-5125ffbef360";
const beta = "d250c37d-2241-4609-b3ac-18372d8c7284";
const gamma = "770adf2c-5e14-4dc6-8b1d-56585365fe89";
const inviteToken = randomBytes(32).toString("base64url");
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
    await pg.query(`insert into room_messages (id,room_id,user_id,body) values ('unread-beta',$1,'browser-circle-bob','Отдельное непрочитанное')`, [beta]);
    await pg.query("insert into rooms (id,kind,title,created_by) values ($1,'group','Группа по приглашению','browser-circle-bob')", [gamma]);
    await pg.query("insert into room_members (room_id,user_id) values ($1,'browser-circle-bob')", [gamma]);
    await pg.query("insert into friend_links (from_id,to_id,status) values ('browser-circle-bob',$1,'accepted')", [user]);
    await pg.query(
      "insert into circle_group_invites (room_id,issuer_id,recipient_id,token_hash,expires_at) values ($1,'browser-circle-bob',$2,$3,now()+interval '1 hour')",
      [gamma, user, createHash("sha256").update(inviteToken).digest("hex")],
    );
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
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("vv-wave-test-seeded")) {
      sessionStorage.setItem("vv-wave-test-seeded", "1");
      sessionStorage.setItem("vvvion.player", JSON.stringify({
        items: [{ src: "/sounds/message.mp3", file: "fixture.mp3" }],
        mode: "mini", index: 0, playing: false,
      }));
    }
  });
  // Sign only the random session seeded above with the disposable server's test
  // key. This tests member authorization and never exercises sign-up or CAPTCHA.
  const signed = await serializeSignedCookie(cookieName, token, secret);
  await page.context().addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
    domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.equal((await auth.json())?.user?.id, user, "local fixture authenticates as the seeded room member");
  page.setDefaultTimeout(20_000);
  const [response] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === "/api/circle-stream"),
    page.goto(`${base}/?place=chat&lang=ru&room=${alpha}`),
  ]);
  const thread = page.locator('article[data-circle-message="m-130"]');
  await thread.getByText("Пробное сообщение 130", { exact: true }).waitFor();
  assert.equal(response.status(), 200);
  assert.match(response.headers()["content-type"], /text\/event-stream/);
  await thread.getByRole("button", { name: "Выбрать реакцию", exact: true }).click();
  await page.getByRole("button", { name: "Класс", exact: true }).click();
  await thread.getByText("Класс:", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Поиск в диалоге", exact: true }).click();
  const roomSearch = page.getByRole("dialog", { name: "Поиск в диалоге", exact: true });
  await roomSearch.getByRole("searchbox").fill("Пробное сообщение 129");
  await roomSearch.getByRole("button", { name: /Пробное сообщение 129/ }).click();
  await roomSearch.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Поиск в диалоге", exact: true }).click();
  assert.equal(await page.locator('article[data-circle-message="m-005"]').count(), 0);
  await roomSearch.getByRole("searchbox").fill("Пробное сообщение 5");
  await roomSearch.getByRole("button", { name: /Пробное сообщение 5(?:[\s.,]|$)(?![0-9])/ }).click();
  await roomSearch.waitFor({ state: "hidden" });
  await page.locator('article[data-circle-message="m-005"]').waitFor();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Поиск по VVVion", exact: true });
  await palette.getByRole("combobox").fill("Пробное сообщение 129");
  await palette.getByText(/Пробное сообщение 129/).waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  await page.reload();
  await thread.getByText("Класс:", { exact: true }).waitFor();
  const circle = page.locator("[data-circle]");
  const rail = circle.locator(".mm-rail");
  const back = circle.getByRole("button", { name: "К списку", exact: true });
  const mini = page.locator("[data-player-mini]");
  const composer = circle.locator("[data-circle-thread-composer]");
  await mini.waitFor();
  await composer.waitFor();
  async function assertDockClear(label) {
    await page.waitForFunction(() => {
      const p = document.querySelector("[data-player-mini]");
      const c = document.querySelector("[data-circle-thread-composer]");
      if (!p || !c) return false;
      const box = p.getBoundingClientRect();
      return box.height > 0 && c.getBoundingClientRect().bottom < box.top;
    });
    const [p, c] = await Promise.all([mini.boundingBox(), composer.boundingBox()]);
    assert.ok(p && c && c.y + c.height <= p.y, label);
  }
  await assertDockClear("mini player clears composer on phone");
  await page.evaluate(() => document.documentElement.classList.add("vv-kb-open"));
  await mini.waitFor({ state: "hidden" });
  await page.evaluate(() => document.documentElement.classList.remove("vv-kb-open"));
  await assertDockClear("opening keyboard does not discard the player");
  assert.equal(await circle.getByRole("heading", { level: 1, name: "Сообщения" }).count(), 0, "no second visible header on phone");
  for (const width of [640, 768, 1023]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await back.isVisible(), "narrow thread provides a back button at " + width);
    assert.equal(await rail.isVisible(), width >= 768, "the rail stands at the left edge from 768px, not " + width);
  }
  await page.setViewportSize({ width: 1024, height: 800 });
  assert.ok(await rail.isVisible(), "the rail stays beside the list and the talk at 1024px");
  await assertDockClear("mini player clears composer on desktop");
  assert.ok(!await back.isVisible(), "thread relies on the visible room list at 1024px");
  assert.ok(await circle.evaluate(root => window.innerWidth - root.getBoundingClientRect().width < 24), "Circle fills the viewport apart from a possible scrollbar gutter");
  await rail.locator('[data-tour="place-chat"]').locator("span[aria-label^=Непрочитанных]").waitFor();
  await page.setViewportSize({ width: 820, height: 800 });
  await back.click();
  await circle.getByRole("button", { name: /Аудит B/ }).waitFor();
  await page.keyboard.press("Escape");
  await circle.waitFor({ state: "hidden" });
  await page.goto(base + "/#circle-invite=" + inviteToken);
  const invitation = page.getByRole("dialog", { name: "Приглашение в группу", exact: true });
  await invitation.getByRole("button", { name: "Вступить", exact: true }).waitFor();
  const invitationUrl = new URL(page.url());
  assert.equal(invitationUrl.hash, "", "invite token leaves the browser address");
  assert.equal(invitationUrl.searchParams.get("room"), null, "opening the link does not join");
  await invitation.getByRole("button", { name: "Вступить", exact: true }).click();
  await page.waitForURL(url => url.searchParams.get("room") === gamma);
  await circle.locator("header").getByText("Группа по приглашению", { exact: true }).waitFor();
  const desktop = await browser.newPage({ viewport: { width: 1300, height: 800 }, locale: "ru-RU",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) VVVionDesktop/0.4.4" });
  await desktop.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await desktop.context().addCookies(await page.context().cookies());
  await desktop.goto(base + "/?place=chat");
  const desktopCircle = desktop.locator("[data-circle]");
  await desktopCircle.getByRole("heading", { name: "Чаты" }).waitFor();
  assert.equal(await desktop.locator("html.vv-desktop").count(), 1);
  assert.equal(await desktopCircle.locator('nav[data-site-nav="sections"]').first().isVisible(), false);
  await desktop.evaluate(() => window.__vvvionNavigate("/?place=feed"));
  await desktopCircle.getByRole("heading", { name: "Лента" }).waitFor();
  await desktop.evaluate(() => window.__vvvionNavigate("/"));
  await desktopCircle.waitFor({ state: "hidden" });

  console.log("Circle wave: SSE, persisted emoji, search, unread navigation, recipient-confirmed invite, and room navigation at 390/640/768/820/1023/1024px");
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
