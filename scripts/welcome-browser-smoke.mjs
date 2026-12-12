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
const accounts = ["user","admin","free"].map(id => ({ id: "circle-profile-" + id, session: randomUUID() }));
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
    await pg.query("insert into premium_grants(user_id,until_at,source,updated_at) values ($1,now()+interval '1 hour','shop',now())", [accounts[0].id]);
    await pg.query("insert into members (user_id, role) values ($1,'admin')", [accounts[1].id]);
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
  const ordinary = await serializeSignedCookie(cookieName, accounts[1].session, secret);
  const denied = await fetch(base + "/api/chat",{method:"POST",headers:{"content-type":"application/json",origin:base,cookie:ordinary.split(";")[0]},body:JSON.stringify(payload)});
  assert.equal(denied.status,403,"Admin without Premium cannot bypass Forge access");
  const freeSigned = await serializeSignedCookie(cookieName, accounts[2].session, secret);
  const freeDenied = await fetch(base + "/api/chat", {method:"POST",headers:{"content-type":"application/json",origin:base,cookie:freeSigned.split(";")[0]},body:JSON.stringify(payload)});
  assert.equal(freeDenied.status,403,"A signed-in Free user cannot access Forge");
  assert.equal((await post(payload)).status, 401, "Forge rejects guest access");
  assert.equal((await post({...payload,messages:[{role:"system",content:"arbitrary"}]}, true)).status, 400, "Forge validates input before model access");
  assert.equal((await post(payload,true)).status, 404, "Forge refuses models outside the builtin catalog");
  assert.equal((await post({...payload,model:"forge-fixture"},true)).status, 404, "Existing catalog model is disabled by default");
  console.log("PASS Forge API gates (guest, malformed request, unknown model, default off)");
  if (process.argv.includes("--http-only")) process.exitCode = 0;
  else {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const admin = await browser.newContext({ viewport:{width:390,height:844}, serviceWorkers:"block", reducedMotion:"reduce" });
  await admin.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const adminSigned = await serializeSignedCookie(cookieName, accounts[1].session, secret);
  await admin.addCookies([{name:cookieName,value:adminSigned.split(";")[0].slice(cookieName.length+1),domain:"127.0.0.1",path:"/",secure:true,httpOnly:true,sameSite:"Lax"}]);
  const adminPage = await admin.newPage();
  await adminPage.goto(base + "/?place=admin&adminTab=models&lang=en");
  const flag = adminPage.getByRole("heading",{name:"Forge fixture",exact:true}).locator("..").getByRole("checkbox",{name:/Allow in VVVion Forge/});
  await flag.waitFor({timeout:25_000});
  assert.equal(await flag.isChecked(),false);
  const free = await browser.newContext({ viewport:{width:1280,height:800}, serviceWorkers:"block", reducedMotion:"reduce" });
  try {
    await free.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await free.addCookies([{name:cookieName,value:freeSigned.split(";")[0].slice(cookieName.length+1),domain:"127.0.0.1",path:"/",secure:true,httpOnly:true,sameSite:"Lax"}]);
    const page = await free.newPage();
    await page.goto(base + "/?lang=en");
    await page.getByRole("heading",{level:1}).filter({hasText:/, Fixture$/}).waitFor();
    const button = page.getByRole("link", {name:/VVVion Forge/});
    if (!(await button.isVisible())) await page.locator('[data-tour="history"]').click();
    await button.click();
    await page.getByText("The code studio is included in VVVion Premium.",{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,"/forge");
    assert.equal(await page.locator(".forge-studio").count(), 0);
    console.log("PASS Forge Premium gate in the Free user's sidebar");
  } finally { await free.close(); }
  const studyStarts = {
    ru: ["Учиться в чате", "Научи меня: "],
    en: ["Learn in chat", "Teach me about "],
    kk: ["Чатта оқу", "Маған мына тақырыпты түсіндір: "],
  };
  let toggleRequest;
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
        const composer = page.locator("#composer");
        assert.ok(await composer.isVisible());
        const [studyLabel, studyPrompt] = studyStarts[lang];
        const study = page.getByRole("button",{name:studyLabel,exact:true});
        let studyRequests = 0;
        const trackStudy = request => {
          if (request.method() === "POST" && new URL(request.url()).pathname === "/api/chat") studyRequests++;
        };
        page.on("request", trackStudy);
        await study.click();
        await page.waitForFunction(expected => {
          const composer = document.getElementById("composer");
          return composer === document.activeElement && composer.value === expected && composer.selectionStart === expected.length;
        }, studyPrompt);
        await composer.fill("Existing draft");
        await study.click();
        assert.equal(await composer.inputValue(),"Existing draft");
        assert.equal(studyRequests,0,"Study starter edits a draft but never submits it");
        page.off("request", trackStudy);
        await composer.fill("");
        result.push(visible);
        if (lang === "en" && !process.argv.includes("--welcome-only")) {
          const button = page.getByRole("link", {name:/VVVion Forge/});
          if (!(await button.isVisible())) await page.locator('[data-tour="history"]').click();
          await button.click();
          if (!logged) {
            assert.equal(await page.locator(".forge-studio").count(), 0);
            await page.getByRole("link",{name:"Sign in",exact:true}).waitFor();
            const signIn = new URL(await page.getByRole("link",{name:"Sign in",exact:true}).getAttribute("href"),base);
            assert.equal(signIn.origin,base);
            assert.equal(signIn.pathname,"/login");
            assert.equal(signIn.searchParams.get("redirect"),"/forge");
          } else {
            const studio = page.getByRole("main", {name:"VVVion Forge"});
            await studio.waitFor();
            const empty = studio.getByText("No models available in Forge yet", {exact:true});
            await empty.waitFor();
            assert.equal(await studio.getByRole("combobox").count(),0);
            assert.equal(await studio.getByRole("button",{name:"Propose changes",exact:true}).count(),0);
            const zipDownload = page.waitForEvent("download");
            await studio.getByRole("button",{name:".zip",exact:true}).click();
            const downloaded = await zipDownload;
            assert.equal(downloaded.suggestedFilename(),"vvvion-forge.zip");
            const initialEditor = studio.getByRole("textbox",{name:"index.html"});
            await initialEditor.fill("<h1>Before importing ZIP</h1>");
            assert.equal(await initialEditor.inputValue(),"<h1>Before importing ZIP</h1>");
            await studio.locator('input[type=file]').setInputFiles({
              name:"vvvion-forge.zip", mimeType:"application/zip", buffer:await readFile(await downloaded.path()),
            });
            await page.waitForFunction(() => {
              const input = document.querySelector('textarea[aria-label="index.html"]');
              return input && !input.readOnly && input.value.includes("Hello, Forge.");
            });
            assert.equal(await studio.getByRole("alert").count(),0);
            await page.setViewportSize({width:390,height:844});
            const action = name => studio.getByRole("button",{name,exact:true});
            await action("Find in file").click();
            await studio.getByRole("textbox",{name:"Find in file"}).fill("Hello");
            await studio.getByRole("textbox",{name:"Replace with"}).fill("Welcome");
            await action("Replace all").click();
            assert.match(await initialEditor.inputValue(), /Welcome, Forge/);
            await action("Undo changes").click();
            assert.match(await initialEditor.inputValue(), /Hello, Forge/);
            await action("Redo").click();
            assert.match(await initialEditor.inputValue(), /Welcome, Forge/);
            await action("Undo changes").click();
            await action("Find in file").click();
            await action("Preview").click();
            await action("768").click();
            await action("Expand").click();
            assert.equal(await studio.locator("iframe").evaluate(el => el.clientWidth),768);
            await page.waitForFunction(() => document.querySelector(".forge-frame iframe")?.getBoundingClientRect().height > 100);
            for (const [width,height] of [[320,568],[740,360],[390,844]]) {
              await page.setViewportSize({width,height});
              assert.ok(await studio.evaluate(el => el.scrollWidth <= el.clientWidth));
            }
            await action("Collapse").click();
            await studio.locator("iframe").contentFrame().getByRole("heading",{name:"Hello, Forge."}).waitFor();
            assert.equal(await studio.evaluate(el => el.scrollWidth <= el.clientWidth),true,"Forge fits the mobile viewport");
            await studio.getByRole("button",{name:"Code",exact:true}).click();
            await studio.getByRole("textbox",{name:"index.html"}).fill("<h1>Saved draft</h1>");
            await page.reload();
            assert.equal(new URL(page.url()).pathname,"/forge");
            const restored = studio.getByRole("textbox",{name:"index.html"});
            await restored.waitFor();
            assert.equal(await restored.inputValue(),"<h1>Saved draft</h1>");
            await page.setViewportSize({width:1280,height:800});
            console.log("PASS Forge manual mode, ZIP export/import, mobile preview and same-tab draft recovery");
            const mutation = adminPage.waitForRequest(req => req.method() === "POST" && req.url().includes("/_serverFn/"));
            await flag.click();
            toggleRequest = await mutation;
            await adminPage.getByText("Forge access updated",{exact:true}).waitFor();
            const replay = await context.request.post(toggleRequest.url(), {headers:{"content-type":toggleRequest.headers()["content-type"],origin:base,"x-tsr-serverfn":"true"},data:toggleRequest.postData()});
            const replayBody = await replay.text();
            assert.ok(replay.status() >= 400 || replayBody.includes("Недостаточно прав"), "Non-admin cannot modify model access");
            await studio.getByRole("button",{name:"Check again",exact:true}).click();
            await studio.getByRole("combobox").getByRole("option",{name:"Forge fixture",exact:true}).waitFor({state:"attached"});
            assert.equal(await studio.getByRole("combobox").getByRole("option").count(),1);
            const editor = studio.getByRole("textbox",{name:"index.html"});
            await editor.fill('<main><h1>Safe site</h1><script>window.top.location="https://outside.invalid"</script><form>Hidden form</form><img src="https://outside.invalid/p.png"></main>');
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
            await Promise.all([
              adminPage.waitForResponse(res => res.request().method() === "POST" && res.url() === toggleRequest.url()),
              flag.click(),
            ]);
            await adminPage.getByRole("heading",{name:"Forge fixture",exact:true}).locator("..").locator("input[type=checkbox]:not(:checked):not(:disabled)").last().waitFor();
            await studio.getByRole("button",{name:"Close",exact:true}).click();
            await page.waitForURL(base + "/?lang=en");
            await page.goto(base + "/forge?lang=en");
            await empty.waitFor();
            assert.equal((await post({...payload,model:"forge-fixture"},true)).status,404);
            console.log("PASS Forge flag (admin on/off, no model placeholder, server blocks disabled model)");
            await studio.getByRole("button",{name:"Close",exact:true}).click();
            await studio.waitFor({state:"hidden"});
            assert.equal(new URL(page.url()).pathname,"/");
          }
        }
      } finally { await context.close(); }
    }
    assert.deepEqual(result[0],result[1]);
    console.log("PASS welcome",lang,width);
  }
  await admin.close();
  }
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([new Promise(r => server.once("exit",r)),delay(3_000)]);
  }
  await rm(data,{recursive:true,force:true});
}
