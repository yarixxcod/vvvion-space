// Account-isolated assistant naming on a disposable local database. No provider traffic.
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

const data = await mkdtemp(join(tmpdir(), "vv-assistant-name-browser-"));
const port = Number(process.env.ASSISTANT_NAME_SMOKE_PORT || "8874");
const base = `http://127.0.0.1:${port}`;
const secret = "local-assistant-name-browser-fixture-not-for-deployment";
const accounts = ["one", "two"].map(id => ({ id: "assistant-name-" + id, session: randomUUID() }));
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
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const open = async ({ id, session }) => {
    const signed = await serializeSignedCookie(cookieName, session, secret);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", serviceWorkers: "block" });
    await context.addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
      domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname !== "/api/chat") return route.continue();
      return route.request().method() === "POST"
        ? route.fulfill({ contentType: "text/event-stream", body: 'event: delta\ndata: {"text":"Local assistant fixture"}\n\nevent: done\ndata: {}\n\n' })
        : route.fulfill({ json: { ok: true, limited: false } });
    });
    const auth = await context.request.get(base + "/api/auth/get-session");
    assert.equal((await auth.json())?.user?.id, id);
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    await page.addInitScript(() => localStorage.setItem("yaronetic.displayName", "Abandoned unscoped name"));
    await page.goto(base + "/?lang=en");
    return { page, context };
  };
  const settings = async page => {
    await page.locator(".app-root header").getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    const field = dialog.getByRole("textbox", { name: "Assistant name", exact: true });
    await dialog.locator('input[placeholder="vvvion.space"]:enabled').waitFor();
    return { dialog, field };
  };

  const a = await open(accounts[0]);
  const first = await settings(a.page);
  assert.equal(await first.field.inputValue(), "", "legacy browser nickname cannot seed an account");
  await first.field.fill("Көмекші 🌿");
  await first.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await first.dialog.getByText("Name saved", { exact: true }).waitFor();
  await a.context.close();

  const b = await open(accounts[1]);
  const other = await settings(b.page);
  assert.equal(await other.field.inputValue(), "", "second account has no copy of first account's nickname");
  await b.context.close();

  const c = await open(accounts[0]);
  const newWindow = await settings(c.page);
  assert.equal(await newWindow.field.inputValue(), "Көмекші 🌿", "saved nickname is read on a new browser session");
  await newWindow.dialog.getByRole("button", { name: "Close", exact: true }).filter({ visible: true }).click();
  await c.page.locator("#composer").fill("Say hi in this local UI fixture");
  await c.page.getByRole("button", { name: "Send", exact: true }).filter({ visible: true }).click();
  await c.page.getByText("Local assistant fixture", { exact: true }).waitFor();
  await c.page.locator(".group\\/msg").getByText("Көмекші 🌿", { exact: true }).waitFor();
  const reset = await settings(c.page);
  await reset.field.fill("");
  await reset.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await reset.dialog.getByText("Name saved", { exact: true }).waitFor();
  await c.context.close();

  const d = await open(accounts[0]);
  assert.equal(await (await settings(d.page)).field.inputValue(), "", "reset persists across browser sessions");
  console.log("Assistant name at 390px: live save, old local nickname ignored, second account isolated, persisted display, and reset.");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
