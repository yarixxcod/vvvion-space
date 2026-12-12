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

const data = await mkdtemp(join(tmpdir(), "commerce-browser-"));
const port = Number(process.env.COMMERCE_SMOKE_PORT || "8853");
const base = `http://127.0.0.1:${port}`;
const email = "commerce@example.invalid";
const secret = "local-commerce-browser-fixture-not-for-production";
const token = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
const user = "browser-commerce-user";
let browser;
let server;
try {
  const pg = new PGlite(data);
  try {
    await pg.exec(
      "create table _migrations(name text primary key, applied_at timestamptz not null default now())",
    );
    for (const name of (await readdir("migrations"))
      .filter((path) => path.endsWith(".sql"))
      .sort()) {
      await pg.transaction(async (tx) => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    await pg.query(
      `insert into "user" (id,name,email,"emailVerified") values ($1,'Alice',$2,true),('browser-circle-bob','Bob','bob@example.invalid',true)`,
      [user, email],
    );
    await pg.query(
      `insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('local-test-session',$1,$2,now()+interval '1 hour',now())`,
      [user, token],
    );
    await pg.query(
      "insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)",
      [user],
    );
    await pg.query("insert into members (user_id,role) values ($1,'admin')", [user]);
    await pg.query("insert into wallets (user_id,balance,last_grant_at) values ($1,12345,now())", [
      user,
    ]);
    await pg.exec("update shop_prices set price = 1275 where sku = 'boost'");
  } finally {
    await pg.close();
  }

  // No production environment, credentials or third-party connections in this fixture.
  const guard = join(data, "loopback-only.cjs");
  await writeFile(
    guard,
    `
    const net = require("node:net");
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...args) {
      const opt = Array.isArray(args[0]) ? args[0][0] : args[0];
      const host = typeof opt === "object" && opt ? opt.host :
        typeof opt === "number" && typeof args[1] === "string" ? args[1] : undefined;
      if (host && !["localhost", "127.0.0.1", "::1"].includes(host)) {
        throw new Error("Outbound networking is disabled in the commerce test.");
      }
      return connect.apply(this, args);
    };
  `,
  );
  server = spawn(process.execPath, ["--require", guard, ".output/server/index.mjs"], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: "",
      PGLITE_DATA_DIR: data,
      PORT: String(port),
      HOST: "127.0.0.1",
      NITRO_PORT: String(port),
      NITRO_HOST: "127.0.0.1",
      BETTER_AUTH_URL: base,
      BETTER_AUTH_SECRET: secret,
      VITE_AUTH_ENABLED: "true",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 30; i++) {
    if (
      await fetch(base).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i === 29) throw new Error("Local Nitro app unavailable");
    await delay(500);
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const geometry = async (locator) => {
    assert.equal(await locator.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
  };
  for (const [width, lang, theme, motion] of [
    [390, "ru", "dark", "no-preference"],
    [1280, "ru", "light", "reduce"],
    [360, "kk", "light", "reduce"],
    [820, "en", "dark", "no-preference"],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      reducedMotion: motion,
      serviceWorkers: "block",
    });
    try {
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
      );
      let writes = 0;
      await context.route(/\/api\/(shop\/purchase|vubli\/)/, async (route) => {
        if (route.request().method() !== "GET") {
          writes++;
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
      const signed = await serializeSignedCookie(cookieName, token, secret);
      await context.addCookies([
        {
          name: cookieName,
          value: signed.split(";")[0].slice(cookieName.length + 1),
          domain: "127.0.0.1",
          path: "/",
          secure: true,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      await page.addInitScript((mode) => localStorage.setItem("yaronetic.theme", mode), theme);
      const auth = await page.request.get(base + "/api/auth/get-session");
      assert.equal((await auth.json())?.user?.id, user);
      const catalog = await page.request.get(base + "/api/shop/catalog");
      assert.equal((await catalog.json()).items.find((item) => item.sku === "boost").price, 1275);
      await page.goto(`${base}/?place=shop&lang=${lang}`);
      const panel = page.locator("#circle-panel");
      const categories = {
        ru: ["Главное", "Подписки", "ИИ", "Хранилище", "Роли и персонажи", "Подарки"],
        en: ["Featured", "Subscriptions", "AI", "Storage", "Roles and characters", "Gifts"],
        kk: ["Басты", "Жазылымдар", "ЖИ", "Сақтау орны", "Рөлдер мен кейіпкерлер", "Сыйлықтар"],
      }[lang];
      const shopNav = panel.getByRole("navigation", {
        name: { ru: "Разделы магазина", en: "Shop sections", kk: "Дүкен бөлімдері" }[lang],
      });
      const pick = async (label) => {
        await shopNav.getByRole("button", { name: label, exact: true }).click();
        await shopNav.getByRole("button", { name: label, exact: true, pressed: true }).waitFor();
      };
      assert.equal(
        await panel.locator(".vv-bank-coin-disc").count(),
        0,
        "Shop does not mount the rotating coin",
      );
      for (const label of categories) {
        await pick(label);
        await geometry(panel);
      }
      await pick(categories[1]);
      const compare = panel.getByRole("table", {
        name: { ru: "Сравнение тарифов Free и Premium", en: "Free and Premium plan comparison", kk: "Free және Premium тарифтерін салыстыру" }[lang],
      });
      await compare.waitFor();
      const requests = compare.getByRole("row").filter({ hasText: { ru: "Запросы к ИИ", en: "AI requests", kk: "ЖИ сұраулары" }[lang] });
      assert.deepEqual(await requests.getByRole("cell").allTextContents(), ["30", "120"]);
      const tokens = compare.getByRole("row").filter({ hasText: { ru: "Токены ИИ", en: "AI tokens", kk: "ЖИ токендері" }[lang] });
      assert.deepEqual((await tokens.getByRole("cell").allTextContents()).map((v) => v.replace(/[\s,]/g, "")), ["120000", "600000"]);
      await geometry(compare);
      await pick(categories[2]);
      await panel
        .getByText(/1[\s\u00a0\u202f]275/)
        .first()
        .waitFor();
      if (lang === "ru") {
        await panel
          .getByRole("button", { name: "Докупить лимит", exact: true })
          .first()
          .click();
        const buy = page.locator('[aria-labelledby="purchase-title"]');
        await buy.waitFor();
        await buy.getByRole("heading", { name: "Пакет лимитов ИИ" }).waitFor();
        assert.match((await buy.textContent()).replace(/\s/g, ""), /\+100запросов·\+400000токеновна24часа/);
        assert.equal(
          await buy
            .getByText(/1[\s\u00a0\u202f]275/)
            .first()
            .isVisible(),
          true,
        );
        await buy.getByRole("button", { name: "Закрыть", exact: true }).click();
        await buy.waitFor({ state: "hidden" });
      }
      if (process.env.COMMERCE_SCREENSHOTS) {
        await pick(categories[0]);
        await page.screenshot({
          path: join(process.env.COMMERCE_SCREENSHOTS, `shop-${width}.png`),
        });
      }
      await page.goto(`${base}/?place=bank&lang=${lang}`);
      const topupLabel = { ru: /Пополнить/, en: /Top up/, kk: /толықтыру|Толықтыру/ }[lang];
      const topup = panel.getByRole("button", { name: topupLabel }).first();
      await topup.waitFor();
      await geometry(panel);
      const disc = panel.locator(".vv-bank-coin-disc");
      const face = panel.locator(".vv-bank-coin-front");
      const reverse = panel.locator(".vv-bank-coin-back");
      for (const [side, asset] of [[face, "bank-front.svg"], [reverse, "bank-back.svg"]]) {
        await side.waitFor();
        assert.equal(await side.getAttribute("src"), `/images/vuble/${asset}`);
        assert.equal(await side.evaluate((img) => img.decode().then(() => img.naturalWidth > 0)), true);
      }
      assert.equal(await disc.locator(".vv-bank-coin-rim").count(), 32);
      const relief = async (side) => side.evaluate((element) =>
        new DOMMatrixReadOnly(getComputedStyle(element).transform).m43);
      assert.ok(await relief(face) >= 3, "front is raised off the center plane");
      assert.ok(await relief(reverse) <= -3, "reverse closes the opposite edge of the coin");
      await panel
        .locator(`.vv-bank-coin-disc[data-spin="${motion === "reduce" ? "off" : "on"}"]`)
        .waitFor();
      assert.equal(
        await disc.evaluate((el) => getComputedStyle(el).animationName),
        motion === "reduce" ? "none" : "vv-bank-vuble-turn",
      );
      if (motion !== "reduce") {
        assert.equal(
          await disc.evaluate((el) => getComputedStyle(el).animationIterationCount),
          "infinite",
        );
        assert.equal(await disc.evaluate((el) => {
          const [start, end] = el.getAnimations()[0].effect.getKeyframes();
          const first = new DOMMatrix(start.transform).toFloat64Array();
          const last = new DOMMatrix(end.transform).toFloat64Array();
          return first.every((value, i) => Math.abs(value - last[i]) < 1e-6);
        }), true, "the 360° rotation has no discontinuity at the loop seam");
      }

      if (process.env.COMMERCE_SCREENSHOTS) {
        await page.screenshot({
          path: join(process.env.COMMERCE_SCREENSHOTS, `bank-${width}.png`),
        });
      }
      await topup.click();
      const dialog = page.locator('[aria-labelledby="topup-title"]');
      await dialog.waitFor();
      await geometry(dialog);
      await panel.locator('.vv-bank-coin-disc[data-spin="off"]').waitFor();
      if (motion !== "reduce") {
        assert.equal(
          await disc.evaluate((el) => getComputedStyle(el).animationPlayState),
          "paused",
        );
      }

      const quote = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/vubli/quote" &&
          new URL(response.url()).searchParams.get("rub") === "500",
      );
      await dialog.locator("#topup-rub").fill("500");
      const result = await quote;
      assert.equal(result.ok(), true);
      assert.ok((await result.json()).vubliTotal > 0);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(
        writes,
        0,
        "opening purchase or top-up and editing amount must not write or charge",
      );
      console.log(
        `Commerce browser: ${width}px ${lang} ${theme}, catalog, plan limits, boost confirmation and Bank quote passed`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
