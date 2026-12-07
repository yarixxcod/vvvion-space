// Publish a fixture chat from the real menu and exercise clipboard feedback. No external requests.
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

const data = await mkdtemp(join(tmpdir(), "vv-share-browser-"));
const port = Number(process.env.SHARE_SMOKE_PORT || "8868");
const base = `http://127.0.0.1:${port}`;
const secret = "local-share-browser-fixture-not-for-deployment";
const accounts = ["user"].map(id => ({ id: "share-fixture-" + id, session: randomUUID() }));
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
      await pg.query("insert into saved_chats (id,user_id,title,messages,created_at,updated_at) values ($1,$2,$3,$4::jsonb,now(),now())", [
        "share-browser-fixture", id, "Проверка ссылки", JSON.stringify([{id: "fixture-message", role: "user", content: "Только локальный диалог", createdAt: Date.now()}]),
      ]);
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

  for (const width of [320, 390, 820, 1440]) {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage", ...(process.env.CHROMIUM_SINGLE_PROCESS === "1" ? ["--no-zygote", "--single-process", "--disable-gpu"] : [])] });
    const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block",
      isMobile: width < 600, hasTouch: width < 1000 });
    try {
      const [account] = accounts;
      const signed = await serializeSignedCookie(cookieName, account.session, secret);
      await context.addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
        domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
      await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      const auth = await context.request.get(base + "/api/auth/get-session");
      assert.equal((await auth.json())?.user?.id, account.id);
      const page = await context.newPage();
      await page.addInitScript(() => {
        window.fixtureClipboard = [];
        window.fixtureClipboardBlocked = false;
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
          writeText(text) {
            if (window.fixtureClipboardBlocked) return Promise.reject(new Error("Denied by browser"));
            window.fixtureClipboard.push(text);
            return Promise.resolve();
          },
        } });
        document.execCommand = () => false;
      });
      page.setDefaultTimeout(15_000);
      await page.goto(base + "/?chat=share-browser-fixture&lang=ru");
      const message = page.getByText("Только локальный диалог", { exact: true });
      await message.waitFor();
      if (width === 390) {
        const menu = page.locator("[data-message-actions]");
        const held = () => message.dispatchEvent("pointerdown", {
          pointerType: "touch", isPrimary: true, clientX: 90, clientY: 180, pointerId: 31,
        });
        await held();
        const browserOwnsHold = await message.evaluate((node) => node.dispatchEvent(new PointerEvent("contextmenu", {
          bubbles: true, cancelable: true, pointerType: "touch", clientX: 90, clientY: 180,
        })));
        assert.equal(browserOwnsHold, true, "the web handler does not cancel the browser's selection menu");
        await delay(525);
        assert.equal(await menu.count(), 0, "browser touch hold does not open VVVion actions");
        await message.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true, pointerId: 31 });
        await page.getByRole("button", { name: "Действия с сообщением", exact: true }).click();
        await menu.getByRole("button", { name: "Скопировать", exact: true }).click();
        const copied = page.locator('.vv-notice[data-position="top-center"]');
        await copied.getByText("Скопировано", { exact: true }).waitFor();
        const box = await copied.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height < 200, "copy notice stays clear of the composer");
        await copied.getByRole("button", { name: "Закрыть уведомление" }).click();
        assert.deepEqual(await page.evaluate(() => window.fixtureClipboard.splice(0)), ["Только локальный диалог"]);
        await page.evaluate(() => Object.defineProperty(navigator, "userAgent", {
          configurable: true, value: navigator.userAgent + " vvvionApp/4.0.2",
        }));
        await held();
        await menu.waitFor();
        await message.dispatchEvent("pointerup", { pointerType: "touch", isPrimary: true, pointerId: 31 });
        await page.keyboard.press("Escape");
        await menu.waitFor({ state: "hidden" });
        await page.evaluate(() => { delete navigator.userAgent; });
      }
      await page.locator("[data-chat-header]").getByRole("button", { name: "Ещё", exact: true }).click();
      await page.getByRole("button", { name: "Поделиться диалогом", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Ссылка на диалог" });
      const input = dialog.getByRole("textbox", { name: "Ссылка", exact: true });
      await input.waitFor();
      const link = await input.inputValue();
      assert.match(new URL(link).pathname, /^\/s\/[A-Za-z0-9_-]+$/);
      const status = dialog.getByRole("status");
      await status.filter({ hasText: "Ссылка скопирована" }).waitFor();
      assert.equal(await page.getByText("Ссылка скопирована", { exact: true }).count(), 1);
      const firstBounds = await input.boundingBox();
      const noteBounds = await status.boundingBox();
      assert.ok(firstBounds.y + firstBounds.height <= 700 && firstBounds.x >= 0 &&
        firstBounds.x + firstBounds.width <= width && noteBounds.y + noteBounds.height <= firstBounds.y,
        "copy feedback stays above the link, with the link away from the bottom Android overlay");
      const copy = dialog.getByRole("button", { name: "Копировать", exact: true });
      await copy.click();
      assert.deepEqual(await page.evaluate(() => window.fixtureClipboard), [link, link]);
      assert.equal(await page.locator("[data-sonner-toast]").count(), 0, "neither copy queues a floating toast");
      await page.evaluate(() => { window.fixtureClipboardBlocked = true; });
      await copy.click();
      await status.filter({ hasText: /Выдели ссылку/ }).waitFor();
      assert.equal(await input.inputValue(), link);
      await input.focus();
      assert.ok(await input.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length));
      assert.equal(await page.locator("[data-sonner-toast]").count(), 0, "clipboard denial is also inline");
      const published = await context.request.get(link);
      assert.equal(published.status(), 200);
      assert.match(await published.text(), /Только локальный диалог/);
    } finally {
      await browser.close();
      browser = null;
    }
  }
  console.log("Chat share: no browser long-press menu; preserved app hold, top copy feedback, real publication at 320/390/820/1440px.");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
