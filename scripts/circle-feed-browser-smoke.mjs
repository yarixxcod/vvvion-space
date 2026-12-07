// Requires a local auth-enabled build (NITRO_PRESET=node-server npm run build:web).
// Copy the three PGlite assets from node_modules/@electric-sql/pglite/dist/
// (pglite.data, pglite.wasm, initdb.wasm) into .output/server/_libs for this
// disposable DB fixture. Run with CHROMIUM_PATH or an installed Playwright browser.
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

const data = await mkdtemp(join(tmpdir(), "circle-feed-browser-"));
const port = Number(process.env.CIRCLE_FEED_SMOKE_PORT || "8846");
const base = `http://127.0.0.1:${port}`;
const post = randomUUID();
const missing = randomUUID();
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
      `insert into "user" (id,name,email,"emailVerified") values ($1,'Alice',$2,true)`,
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
    await pg.query(
      "insert into posts (id,user_id,body) values ($1,$2,'Disposable browser fixture post')",
      [post, user],
    );
  } finally {
    await pg.close();
  }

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
      if (host && !["localhost", "127.0.0.1", "::1"].includes(host)) throw Error("Fixture allows only loopback networking.");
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "ru-RU" });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
  );
  // Sign only the random session seeded above with the disposable server's test
  // key. This tests member authorization and never exercises sign-up or CAPTCHA.
  const signed = await serializeSignedCookie(cookieName, token, secret);
  await page.context().addCookies([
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
  const auth = await page.request.get(base + "/api/auth/get-session");
  assert.equal(
    (await auth.json())?.user?.id,
    user,
    "local fixture authenticates as the seeded room member",
  );
  page.setDefaultTimeout(20_000);
  await page.goto(`${base}/?place=feed&lang=en`);
  await page.getByText("Disposable browser fixture post", { exact: true }).waitFor();
  const write = page.getByRole("button", { name: "Write a post", exact: true });
  await write.waitFor();
  const composer = page.getByRole("textbox", { name: "What’s new?" });
  assert.equal(await composer.count(), 0, "feed editor is collapsed on entry");
  await write.click();
  const editor = page.getByRole("dialog", { name: "New post" });
  await editor.waitFor();
  await composer.fill("A draft saved for later");
  await editor.locator('input[type="file"]').setInputFiles({
    name: "draft.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("private fixture attachment"),
  });
  await editor.getByText("draft.txt", { exact: true }).waitFor();
  const closeEditor = editor.getByRole("button", { name: "Close editor" });
  const assertDraft = async () => {
    await write.click();
    assert.equal(await composer.inputValue(), "A draft saved for later");
    await editor.getByText("draft.txt", { exact: true }).waitFor();
    await closeEditor.click();
  };
  await closeEditor.click();
  await assertDraft();
  await page.locator('[data-tour="place-chat"]:visible').click();
  await write.waitFor({ state: "detached" });
  await page.locator('[data-tour="place-feed"]:visible').click();
  await assertDraft();
  await page.getByRole("button", { name: "To chat", exact: true }).click();
  await write.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await page.locator('[data-tour="place-feed"]:visible').click();
  await assertDraft();

  await page.getByRole("button", { name: "Replies, 0" }).click();
  await page.getByRole("textbox", { name: "Reply to the discussion" }).waitFor();

  const jump = (postId) =>
    page.evaluate((id) => {
      sessionStorage.setItem("vvvion.jump", JSON.stringify({ post: id }));
      window.dispatchEvent(new Event("vvvion-jump"));
    }, postId);
  await page.context().setOffline(true);
  await jump(post);
  await page.getByText("Could not open the discussion", { exact: true }).waitFor();
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByRole("textbox", { name: "Reply to the discussion" }).waitFor();

  await jump(missing);
  await page.getByText("This post was deleted or is unavailable", { exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Reply to the discussion" }).count(), 0);
  await page.getByRole("button", { name: "Back to feed", exact: true }).click();
  await page.getByText("Disposable browser fixture post", { exact: true }).waitFor();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${base}/?place=feed&lang=kk`);
  await page.getByRole("button", { name: "Жазба жазу", exact: true }).waitFor();
  const actions = page.getByRole("button", { name: "Жазба әрекеттері", exact: true });
  await actions.click();
  const popover = page.getByRole("dialog", { name: "Жазба әрекеттері", exact: true });
  await popover.getByRole("button", { name: "Бөлісу", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden" });
  await page.getByText("Disposable browser fixture post", { exact: true }).waitFor();
  console.log(
    "Circle feed: collapsed editor, draft recovery across tabs and Circle closing, valid, retry, and missing thread states at 390px; localized anchored actions at 1280px.",
  );
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
