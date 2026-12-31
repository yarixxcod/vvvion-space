// Authenticated privacy/permission exercise. No real Push endpoint is contacted.
// With Nitro node-server: copy PGlite's data/wasm into .output/server/_libs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createECDH, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { serializeSignedCookie } from "better-call";
import { PGlite } from "@electric-sql/pglite";
import { chromium } from "playwright";
import webPush from "web-push";

const root = await mkdtemp(join(tmpdir(), "vv-browser-push-"));
const base = "http://127.0.0.1:" + (process.env.BROWSER_PUSH_SMOKE_PORT || "4492");
const port = new URL(base).port;
const secret = "local-browser-push-fixture-not-a-production-secret";
const sessions = ["alice", "bob"].map(id => ({ id, token: randomUUID() }));
const cookieName = "__Host-grok-auth.session_token";
const cookies = await Promise.all(sessions.map(async ({token}) =>
  (await serializeSignedCookie(cookieName, token, secret)).split(";")[0]));
const pair = webPush.generateVAPIDKeys();
const browserKeys = createECDH("prime256v1");
browserKeys.generateKeys();
const subscription = {
  endpoint: "https://fcm.googleapis.com/wp/browser-push-fixture",
  keys: { p256dh: browserKeys.getPublicKey().toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") },
};
let browser;
let server;
try {
  const db = new PGlite(root);
  try {
    await db.exec("create table _migrations(name text primary key, applied_at timestamptz not null default now())");
    for (const name of (await readdir("migrations")).filter(path => path.endsWith(".sql")).sort()) {
      await db.transaction(async tx => {
        await tx.exec(await readFile(join("migrations", name), "utf8"));
        await tx.query("insert into _migrations(name) values ($1)", [name]);
      });
    }
    for (const { id, token } of sessions) {
      await db.query('insert into "user"(id,name,email,"emailVerified") values ($1,$1,$2,true)', [id, id + "@example.invalid"]);
      await db.query('insert into "session"(id,"userId",token,"expiresAt","updatedAt") values ($1,$1,$2,now()+interval \'1 hour\',now())', [id, token]);
      await db.query("insert into user_interests(user_id,topics,tone,skipped) values ($1,'','clear',true)", [id]);
    }
  } finally { await db.close(); }
  server = spawn(process.execPath, [".output/server/index.mjs"], { env: {
    PATH: process.env.PATH, HOME: root, PORT: port, NITRO_HOST: "127.0.0.1", DATABASE_URL: "", PGLITE_DATA_DIR: root,
    BETTER_AUTH_URL: base, BETTER_AUTH_SECRET: secret, VITE_AUTH_ENABLED: "true",
    WEB_PUSH_PUBLIC_KEY: pair.publicKey, WEB_PUSH_PRIVATE_KEY: pair.privateKey, WEB_PUSH_CONTACT: "mailto:fixture@example.invalid",
  }, stdio: ["ignore", "ignore", "inherit"] });
  for (let i = 0; i < 60; i++) {
    if (await fetch(base + "/api/health",{ signal:AbortSignal.timeout(3000) }).then(r => r.ok, () => false)) break;
    if (server.exitCode != null || i === 59) throw new Error("Local app unavailable");
    await delay(500);
  }
  const path = base + "/api/push/settings?channel=browser";
  const send = (action, i = 0, origin = base) => fetch(path, {
    method: "PUT", headers: { "content-type": "application/json", cookie: cookies[i], origin },
    body: JSON.stringify({ action, endpoint: subscription.endpoint, ...subscription.keys }),
  });
  assert.equal((await fetch(path)).status, 401);
  assert.deepEqual(await fetch(path, { headers: { cookie: cookies[0] } }).then(r => r.json()), { publicKey: pair.publicKey });
  assert.equal((await send("enable", 0, "https://evil.example")).status, 403);
  assert.deepEqual(await send("enable").then(r => r.json()), { enabled: true });
  // TLS ends at the proxy: the server sees http while Chrome sends an https Origin.
  assert.deepEqual(await send("status", 0, base.replace("http:", "https:")).then(r => r.json()), { enabled: true });
  assert.deepEqual(await send("status", 1).then(r => r.json()), { enabled: false });
  assert.deepEqual(await send("disable", 1).then(r => r.json()), { enabled: false });
  assert.deepEqual(await send("status").then(r => r.json()), { enabled: true });
  assert.deepEqual(await send("disable").then(r => r.json()), { enabled: false });

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const open = async (shell = false) => {
    const context = await browser.newContext({
      viewport:{width:390,height:844},
      userAgent:"Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/138.0.0.0 Mobile Safari/537.36" + (shell ? " vvvionApp/4.0.2" : ""),
    });
    await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await context.addCookies([{name:cookieName,value:cookies[0].slice(cookieName.length+1),domain:"127.0.0.1",path:"/",secure:true,httpOnly:true,sameSite:"Lax"}]);
    await context.addInitScript(({ publicKey, subscription }) => {
      window.permissionCalls = 0;
      let permission = "default";
      let current = null;
      const mock = { ...subscription, toJSON: () => subscription, options: {
        applicationServerKey: Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0)).buffer,
      }, unsubscribe: async () => { current = null; return true; } };
      const reg = {
        pushManager: { getSubscription: async () => current, subscribe: async () => { current = mock; return current; } },
        getNotifications: async () => [],
      };
      Object.defineProperty(Notification, "permission", { get: () => permission });
      Notification.requestPermission = async () => { window.permissionCalls++; permission = "granted"; return permission; };
      Object.defineProperty(navigator, "serviceWorker", { value: {
        register: async () => reg, ready: Promise.resolve(reg), getRegistration: async () => reg,
      } });
    }, { publicKey: pair.publicKey, subscription });
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("response", (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${new URL(response.url()).pathname}`); });
    await page.goto(base + "/?lang=en");
    await page.getByRole("heading",{level:1}).filter({hasText:/alice/i}).waitFor({ timeout:25000 }).catch(async (error) => {
      const text = await page.locator("body").innerText().catch(() => "");
      const session = await page.evaluate(() => fetch("/api/auth/get-session", { credentials: "include" }).then(async (r) => `${r.status} ${(await r.text()).slice(0, 60)}`)).catch(String);
      throw new Error(`No signed-in welcome, shell=${shell}.\nSession: ${session}\nErrors: ${problems.join(" | ").slice(0, 280)}\nPage: ${text.replace(/\s+/g, " ").slice(0, 80)}`, { cause: error });
    });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("vv-account-panel", { detail: "settings" })));
    if (!(await page.getByRole("dialog",{name:"System settings"}).isVisible())) {
      await page.locator('button[aria-label]').evaluateAll(buttons => {
        const target = buttons.find(el => el.getAttribute('aria-label') === "Settings");
        target?.click();
      });
    }
    return { page, context };
  };
  const chrome = await open();
  const browserCard = chrome.page.locator("section").filter({ has:chrome.page.getByRole("heading",{name:"Browser notifications",exact:true}) }).last();
  await browserCard.getByRole("switch",{name:"Browser notifications",exact:true,checked:false}).waitFor({timeout:18000});
  assert.equal(await chrome.page.evaluate(() => window.permissionCalls),0,"no permission request on page/settings load");
  assert.equal(await chrome.page.getByText("Android permission",{exact:true}).count(),0);
  await browserCard.getByRole("switch",{name:"Browser notifications",exact:true,checked:false}).click();
  await browserCard.getByRole("switch",{name:"Browser notifications",exact:true,checked:true}).waitFor();
  assert.equal(await chrome.page.evaluate(() => window.permissionCalls),1);
  await browserCard.getByRole("switch",{name:"Browser notifications",exact:true,checked:true}).click();
  await browserCard.getByRole("switch",{name:"Browser notifications",exact:true,checked:false}).waitFor();

  const android = await open(true);
  await android.page.getByText("Android permission",{exact:true}).waitFor();
  assert.equal(await android.page.getByRole("heading",{name:"Browser notifications",exact:true}).count(),0);
  assert.equal(await android.page.evaluate(() => window.permissionCalls),0);

  // Last, because it gives the account a chat and the welcome screen is gone after that.
  // Poor connection: the account copy of the chat hangs. The question must appear once, leave
  // the editor, and still reach the model.
  const weak = await open();
  let heldSaves = 0;
  let asked = 0;
  await weak.context.route("**/_serverFn/**", async (route) => {
    if (route.request().method() === "POST" && route.request().postData()?.includes("Slow network question")) { heldSaves++; await delay(12_000); }
    await route.continue().catch(() => undefined);
  });
  await weak.context.route("**/api/chat", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    asked++;
    return route.fulfill({ contentType: "text/event-stream", body: 'event: delta\ndata: {"text":"Answer over a slow network."}\n\nevent: done\ndata: {}\n\n' });
  });
  await weak.page.goto(base + "/?lang=en");
  const editor = weak.page.locator("textarea#composer:not([disabled])");
  await editor.waitFor({ timeout: 25_000 });
  await editor.fill("Slow network question");
  await weak.page.getByRole("button", { name: "Send", exact: true }).filter({ visible: true }).click();
  await weak.page.locator("main").getByText("Slow network question", { exact: true }).first().waitFor({ timeout: 5_000 });
  await weak.page.waitForFunction(() => document.querySelector("textarea#composer")?.value === "", undefined, { timeout: 1_000 });
  await weak.page.getByText("Answer over a slow network.", { exact: true }).waitFor({ timeout: 9_000 });
  assert.ok(heldSaves > 0, "the account save was really delayed");
  assert.equal(asked, 1);
  assert.equal(await weak.page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("vv-draft-v2:") && localStorage.getItem(key) === "Slow network question")), false);
  // After a finished reply the page offers notifications itself; the browser question follows the tap.
  const offer = weak.page.locator("[data-push-prompt]");
  await offer.waitFor({ timeout: 10_000 });
  assert.equal(await weak.page.evaluate(() => window.permissionCalls), 0);
  await offer.getByRole("button", { name: "Turn on", exact: true }).click();
  await offer.waitFor({ state: "detached" });
  assert.equal(await weak.page.evaluate(() => window.permissionCalls), 1);
  assert.deepEqual(await send("status").then(r => r.json()), { enabled: true });
  console.log("PASS Chrome opt-in/opt-out on mobile; slow-network send; notification offer; Android controls only in app; API auth and session isolation");
} finally {
  await browser?.close();
  if (server && server.exitCode == null) {
    server.kill("SIGTERM");
    await new Promise(resolve => server.once("exit",resolve));
  }
  await rm(root,{recursive:true,force:true});
}
