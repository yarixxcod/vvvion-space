// Welcome parity on a public and a signed-in session, with no provider traffic.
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

const data = await mkdtemp(join(tmpdir(), "vv-welcome-forge-browser-"));
const port = Number(process.env.WELCOME_FORGE_SMOKE_PORT || "4380");
const base = `http://127.0.0.1:${port}`;
const secret = "local-welcome-forge-browser-fixture-not-for-deployment";
const accounts = ["user"].map(id => ({ id: "circle-profile-" + id, session: randomUUID() }));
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
    await pg.exec(`insert into catalog_models (name,display_name,base_url,api_key) values ('forge-fixture','Forge fixture','https://example.invalid/v1','synthetic')`);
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
  const [account] = accounts;
  const signed = await serializeSignedCookie(cookieName, account.session, secret);
  const cookie = signed.split(";")[0];
  const snapshot = { task: "Create a product page", project: [{ path: "index.html", content: "<h1>Site</h1>" }] };
  const payload = { scope:"forge", kind:"custom", webSearch:true, diskAccess:true,
    model:"not-a-catalog-model-fixture", messages:[{role:"user",content:JSON.stringify(snapshot)}] };
  const post = (body, auth = false) => fetch(base + "/api/chat", { method:"POST",
    headers:{"content-type":"application/json", origin:base, ...(auth ? {cookie} : {})}, body:JSON.stringify(body) });
  assert.equal((await post(payload)).status, 401, "Forge rejects guest access");
  assert.equal((await post({...payload,messages:[{role:"system",content:"arbitrary"}]}, true)).status, 400, "Forge validates input before model access");
  assert.equal((await post(payload,true)).status, 404, "Forge refuses models outside the builtin catalog");
  console.log("PASS Forge API gates (guest, malformed request, unknown model)");
  if (process.argv.includes("--http-only")) process.exitCode = 0;
  else {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  for (const [lang, guestName, width] of [["ru","незнакомец",390],["en","stranger",1280],["kk","бейтаныс",820]]) {
    const result = [];
    for (const logged of [false,true]) {
      const context = await browser.newContext({ viewport: {width,height:844}, serviceWorkers:"block", reducedMotion:"reduce" });
      try {
        await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        if (logged) {
          const [account] = accounts;
          const signed = await serializeSignedCookie(cookieName, account.session, secret);
          await context.addCookies([{name:cookieName,value:signed.split(";")[0].slice(cookieName.length+1),domain:"127.0.0.1",path:"/",secure:true,httpOnly:true,sameSite:"Lax"}]);
          const auth = await context.request.get(base + "/api/auth/get-session");
          assert.equal((await auth.json())?.user?.id,account.id);
        }
        const page = await context.newPage();
        await page.goto(base + "/?lang=" + lang);
        const name = logged ? "Fixture" : guestName;
        const headline = page.getByRole("heading",{level:1}).filter({hasText:new RegExp(", " + name + "$","i")});
        await headline.waitFor({timeout:25_000});
        const visible = await headline.evaluate(el => Array.from(el.parentElement.children).map(c => c.tagName));
        assert.ok(await page.locator("#composer").isVisible());
        result.push(visible);
        if (lang === "en") {
          const button = page.getByRole("button", {name:/VVVion Forge/});
          if (!(await button.isVisible())) await page.locator('[data-tour="history"]').click();
          await button.click();
          if (!logged) {
            assert.equal(await page.getByRole("dialog", {name:"VVVion Forge"}).count(), 0);
            await page.getByRole("dialog").waitFor();
          } else {
            const studio = page.getByRole("dialog", {name:"VVVion Forge"});
            await studio.waitFor();
            const editor = studio.getByRole("textbox",{name:"index.html"});
            await editor.fill('<main><h1>Safe site</h1><script>window.top.location="https://outside.invalid"</script><form>Hidden form</form><img src="https://outside.invalid/p.png"></main>');
            await studio.getByRole("button",{name:"Preview",exact:true}).click();
            const iframe = studio.locator("iframe");
            assert.equal(await iframe.getAttribute("sandbox"), "");
            await iframe.contentFrame().getByRole("heading",{name:"Safe site"}).waitFor();
            const source = await iframe.getAttribute("srcdoc");
            assert.ok(!/<(?:script|form|img)\b/i.test(source ?? ""));
            await page.route("**/api/chat", async route => {
              if (route.request().method() !== "POST") return route.continue();
              const data = route.request().postDataJSON();
              assert.equal(data.scope, "forge");
              assert.equal(JSON.parse(data.messages[0].content).task, "Improve the page");
              const proposal = JSON.stringify({summary:"Updated heading",files:[{path:"index.html",content:"<h1>Better site</h1>"}]});
              await route.fulfill({contentType:"text/event-stream",body:"event: delta\ndata: " + JSON.stringify({text:proposal}) + "\n\nevent: done\ndata: {}\n\n"});
            });
            await studio.getByRole("textbox",{name:"What should change?"}).fill("Improve the page");
            await studio.getByRole("button",{name:"Propose changes",exact:true}).click();
            await studio.getByRole("heading",{name:"Review changes"}).waitFor();
            await studio.getByRole("button",{name:"Apply",exact:true}).click();
            await iframe.contentFrame().getByRole("heading",{name:"Better site"}).waitFor();
            await studio.getByRole("button",{name:"Undo changes",exact:true}).click();
            await iframe.contentFrame().getByRole("heading",{name:"Safe site"}).waitFor();
            await page.keyboard.press("Escape");
            await studio.waitFor({state:"hidden"});
          }
        }
      } finally { await context.close(); }
    }
    assert.deepEqual(result[0],result[1]);
    console.log("PASS welcome",lang,width);
  }
  }
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise(r => server.once("exit",r)),delay(3_000)]);
  }
  await rm(data,{recursive:true,force:true});
}
