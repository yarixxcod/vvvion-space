// Authenticated MCP UI exercise on a disposable local database. No external MCP requests.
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

const data = await mkdtemp(join(tmpdir(), "vv-mcp-browser-"));
const port = Number(process.env.MCP_SETTINGS_SMOKE_PORT || "8857");
const base = `http://127.0.0.1:${port}`;
const secret = "local-mcp-browser-fixture-not-for-deployment";
const session = randomUUID();
const cookieName = "__Host-grok-auth.session_token";
const user = "mcp-browser-account";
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
    await pg.query(`insert into "user" (id, name, email, "emailVerified") values ($1,'Fixture','mcp-fixture@example.invalid',true)`, [user]);
    await pg.query(`insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ('mcp-session',$1,$2,now()+interval '1 hour',now())`, [user, session]);
    await pg.query("insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)", [user]);
    await pg.query(
      `insert into mcp_account_servers (user_id,id,slot,label,endpoint,observed_tools,readonly_tools,enabled_tools,status)
      values ($1,$2,0,'Fixture MCP','https://mcp.example.com/api','["search","lookup","write"]','["search","lookup"]','["search"]','ready')`,
      [user, randomUUID()],
    );
    // The shared round is fixed, so the check knows which game opens.
    await pg.query("insert into game_days (day, game, seed) values ((now() at time zone 'utc')::date, 'tiles', 5), ((now() at time zone 'utc')::date + 1, 'tiles', 5)");
  } finally { await pg.close(); }

  const dev = process.argv.includes("--dev");
  const args = dev
    ? ["scripts/with-app-env.mjs", "node_modules/vite/bin/vite.js", "dev", "--host", "127.0.0.1", "--port", String(port), "--strictPort"]
    : [".output/server/index.mjs"];
  server = spawn(process.execPath, args, {
    env: {
      PATH: process.env.PATH, DATABASE_URL: "", PGLITE_DATA_DIR: data, PORT: String(port),
      NITRO_PORT: String(port), NITRO_HOST: "127.0.0.1", BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: secret,
      VITE_AUTH_ENABLED: "true", VV_NO_OUTBOUND: "1", NODE_ENV: dev ? "development" : "production",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 70; i += 1) {
    if (await fetch(base, { signal: AbortSignal.timeout(12_000) }).then((r) => r.ok, () => false)) break;
    if (server.exitCode != null || i === 69) throw new Error("Local app unavailable");
    await delay(500);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const signed = await serializeSignedCookie(cookieName, session, secret);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
  await context.addCookies([{ name: cookieName, value: signed.split(";")[0].slice(cookieName.length + 1),
    domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  await context.route("**/*", (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const auth = await context.request.get(base + "/api/auth/get-session");
  assert.equal((await auth.json())?.user?.id, user);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(base + "/?lang=en");
  await page.getByRole("button", { name: "MCP: 1 server, 1 tool", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "MCP", exact: true });
  await dialog.getByText("Fixture MCP").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Back", exact: true }).evaluate((node) => document.activeElement === node), true);
  await dialog.getByText("Tools (1/3)", { exact: true }).click();
  assert.equal(await dialog.getByRole("checkbox", { name: "write Can change data", exact: true }).isDisabled(), true);
  await dialog.getByRole("checkbox", { name: "lookup", exact: true }).click();
  await dialog.getByText("Tools (2/3)", { exact: true }).waitFor();
  await dialog.getByRole("combobox", { name: "Calls:" }).selectOption("always");
  await dialog.locator("select:not(:disabled)").waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  const secondPage = await context.newPage();
  await secondPage.goto(base + "/?lang=en");
  await secondPage.getByRole("button", { name: "MCP: 1 server, 2 tools", exact: true }).click();
  const secondDialog = secondPage.getByRole("dialog", { name: "MCP", exact: true });
  await secondDialog.getByText("Fixture MCP").waitFor();
  assert.equal(await secondDialog.getByRole("combobox", { name: "Calls:" }).inputValue(), "always");
  for (const name of ["DeepWiki", "Exa", "CoinGecko"]) await secondDialog.getByRole("listitem").filter({ hasText: name }).getByRole("button", { name: `Connect ${name}` }).waitFor();
  await secondDialog.getByText("Your own server", { exact: true }).click();
  await secondDialog.getByRole("textbox", { name: "HTTPS", exact: true }).fill("https://mcp.example.com/api?token=bad");
  await secondDialog.getByRole("button", { name: "Verify and add", exact: true }).click();
  await secondDialog.getByRole("alert").getByText("Use a public HTTPS endpoint", { exact: false }).waitFor();
  assert.equal(await secondDialog.evaluate((node) => node.scrollWidth <= node.clientWidth), true);
  console.log("MCP mobile settings: focus, explicit tool allowlist, account sync, badge, endpoint validation and width passed");

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", hasTouch: true, isMobile: true, serviceWorkers: "block" });
  await phone.addCookies(await context.cookies());
  await phone.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.protocol === "blob:" || url.protocol === "data:" || url.origin === base ? route.continue() : route.abort();
  });
  const app = await phone.newPage();
  app.setDefaultTimeout(15_000);
  await app.goto(base + "/?lang=en");
  await app.locator("textarea#composer:not([disabled])").waitFor();
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const shot = (n) => ({ name: `photo-${n}.png`, mimeType: "image/png", buffer: pixel });
  const ask = app.getByRole("dialog", { name: "Where to take the file from" });
  const pick = async (kind, files) => {
    await app.locator("#chat-file").evaluate((node) => node.click());
    const waiting = app.waitForEvent("filechooser");
    await ask.getByRole("button", { name: kind, exact: true }).click();
    const chooser = await waiting;
    const accept = await chooser.element().getAttribute("accept");
    await chooser.setFiles(files);
    await ask.waitFor({ state: "detached" });
    return accept;
  };
  assert.match(await pick("Gallery", [shot(1)]) ?? "", /image/, "the gallery is asked for pictures");
  const tiles = app.locator("form .ft");
  // The tile with the circle gives way to the finished one, so measure that one, at once.
  await app.waitForFunction(() => document.querySelectorAll("form .ft").length === 1 && !document.querySelector("form .pgr"));
  const [wide, high] = await tiles.first().evaluate((node) => { const box = node.querySelector(".ft-box").getBoundingClientRect(); return [box.width, box.height]; });
  assert.ok(wide > 60 && Math.abs(wide - high) < 1, `a file is a square: ${wide} x ${high}`);
  await pick("Files", Array.from({ length: 12 }, (_, i) => shot(i + 2)));
  await app.waitForFunction(() => document.querySelectorAll("form .ft").length === 10 && !document.querySelector("form .pgr"));
  await app.getByRole("button", { name: "Remove file: photo-1.png" }).click();
  await app.waitForFunction(() => document.querySelectorAll("form .ft").length === 9);
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  await app.evaluate(() => window.dispatchEvent(new CustomEvent("vv-account-panel", { detail: "settings" })));
  await app.getByRole("button", { name: "System status", exact: true }).click();
  const works = app.getByRole("listitem").filter({ hasText: "Database" });
  await works.getByText("Working", { exact: true }).waitFor();
  await app.getByText("Model replies, 24 hours", { exact: true }).waitFor();
  assert.equal(await works.evaluate((node) => node.scrollWidth <= node.clientWidth), true);

  await app.goto(base + "/c/services?svc=fx&lang=en");
  await app.getByRole("region", { name: "Vubli rate" }).getByText("1 ₽ =", { exact: false }).waitFor();
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  await app.goto(base + "/c/play?lang=en");
  await app.getByRole("tab", { name: /Games/ }).click();
  const hall = app.locator("[data-games-catalog]");
  await hall.locator('[data-games-part="mini"]').click();
  await hall.getByRole("region", { name: "Run of the day" }).getByRole("button", { name: "Play" }).click();
  const game = app.locator('[data-arena-game="tiles"]');
  await game.getByRole("button", { name: "Start", exact: true }).click();
  await game.getByRole("button", { name: "Finish", exact: true }).waitFor();
  // A round counts for a quest only when it was really played, so it goes on to 500 points.
  const points = async () => Number((await game.locator("[data-arena-score]").innerText()).replace(/\D/g, ""));
  for (let i = 0; i < 80 && await points() < 500; i++) for (const key of ["ArrowDown", "ArrowLeft", "ArrowDown", "ArrowRight"]) await app.keyboard.press(key, { delay: 40 });
  assert.ok(await points() >= 500, "the round reached the mark");
  await game.getByRole("button", { name: "Finish", exact: true }).click();
  await game.locator(".ar-result").waitFor();
  assert.match(await game.innerText(), /1-day streak/);
  assert.match(await game.innerText(), /daily quest/);
  await game.getByRole("button", { name: "All games", exact: true }).click();
  await hall.getByRole("region", { name: "League" }).getByText("Fixture").waitFor();
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await hall.locator('[data-game-id="mine"]').click();
  await app.locator('[data-arena-game="mine"]').getByRole("button", { name: "Start", exact: true }).click();
  await app.locator(".mine-cell").nth(40).click();
  await app.waitForFunction(() => document.querySelector("[data-arena-score]").textContent !== "0");

  await app.goto(base + "/c/bank?lang=en");
  const crypto = app.getByRole("region", { name: "Crypto and NFT" });
  await crypto.getByRole("button", { name: "Add a wallet" }).click();
  const field = crypto.getByLabel("Public wallet address");
  await field.fill("abandon ability able about above absent absorb abstract absurd abuse access accident");
  await crypto.getByRole("alert").waitFor();
  assert.equal(await crypto.getByRole("button", { name: "Add", exact: true }).isDisabled(), true, "a seed phrase is never sent");
  await field.fill("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
  await crypto.getByRole("button", { name: "Add", exact: true }).click();
  await crypto.getByRole("article", { name: "Ethereum" }).getByText("0xd8da…96045").waitFor();
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  for (const slug of ["shop", "messages"]) {
    await app.goto(`${base}/c/${slug}?lang=en`);
    await app.locator(".h-dvh").first().waitFor();
    await app.waitForTimeout(1_200);
    assert.equal(await app.locator(".h-dvh").count() > 0 && !/something went wrong|invariant/i.test(await app.locator("body").innerText()), true, `${slug} opens by its own link`);
  }
  console.log("Phone: the run of the day, streak, league, mines and a watched wallet passed");
  console.log("Phone: gallery or files, ten square tiles, live system status and the Vubli rate passed");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
