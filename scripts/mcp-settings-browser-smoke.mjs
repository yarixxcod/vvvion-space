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
  assert.equal(await dialog.getByRole("checkbox", { name: "write Not read-only", exact: true }).isDisabled(), true);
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
  await secondDialog.getByRole("textbox", { name: "HTTPS", exact: true }).fill("https://mcp.example.com/api?token=bad");
  await secondDialog.getByRole("button", { name: "Verify and add", exact: true }).click();
  await secondDialog.getByRole("alert").getByText("Use a public HTTPS endpoint", { exact: false }).waitFor();
  assert.equal(await secondDialog.evaluate((node) => node.scrollWidth <= node.clientWidth), true);
  console.log("MCP mobile settings: focus, explicit tool allowlist, account sync, badge, endpoint validation and width passed");
} finally {
  await browser?.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(2000)]);
  }
  await rm(data, { recursive: true, force: true });
}
