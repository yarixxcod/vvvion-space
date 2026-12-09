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

const data = await mkdtemp(join(tmpdir(), "circle-stories-browser-"));
const port = Number(process.env.STORIES_SMOKE_PORT || "8855");
const base = `http://127.0.0.1:${port}`;
const secret = "local-circle-stories-browser-fixture-not-for-production";
const users = ["Alice", "Bob", "Carol"].map((name) => ({
  id: "stories-" + name.toLowerCase(),
  name,
  token: randomUUID(),
}));
const cookieName = "__Host-grok-auth.session_token";
const [alice, bob, carol] = users;
const storyRoute = "/api/circle/stories";
const expired = "95fae4c9-6e85-4106-8bba-b35f6d87c226";
let browser;
let server;
let photoAuthor, viewerAccount;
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
    for (const { id, name, token } of users) {
      await pg.query(`insert into "user" (id,name,email,"emailVerified") values ($1,$2,$3,true)`, [
        id,
        name,
        id + "@example.invalid",
      ]);
      await pg.query(
        `insert into "session" (id,"userId",token,"expiresAt","updatedAt") values ($1,$1,$2,now()+interval '1 hour',now())`,
        [id, token],
      );
      await pg.query(
        "insert into user_interests (user_id,topics,tone,skipped) values ($1,'','clear',true)",
        [id],
      );
      await pg.query("insert into members(user_id) values($1)", [id]);
    }
    await pg.query("insert into friend_links(from_id,to_id,status) values ($1,$2,'accepted')", [
      alice.id,
      bob.id,
    ]);
    const room = "d250c37d-2241-4609-b3ac-18372d8c7284";
    await pg.query("insert into rooms(id,kind,created_by) values($1,'dm',$2)", [room, alice.id]);
    await pg.query("insert into room_members(room_id,user_id) values($1,$2),($1,$3)", [
      room,
      alice.id,
      bob.id,
    ]);
    await pg.query(
      "insert into room_messages(id,room_id,user_id,body) values('fixture-greeting',$1,$2,'Проверочное сообщение')",
      [room, bob.id],
    );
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
        throw new Error("Outbound networking is disabled in the stories test.");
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
  async function as(user, width, lang, theme) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
      serviceWorkers: "block",
    });
    await ctx.route("**/*", (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    await ctx.addInitScript((mode) => localStorage.setItem("yaronetic.theme", mode), theme);
    if (user) {
      const signed = await serializeSignedCookie(cookieName, user.token, secret);
      await ctx.addCookies([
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
      const response = await ctx.request.get(base + "/api/auth/get-session");
      assert.equal((await response.json())?.user?.id, user.id);
    }
    const page = await ctx.newPage();
    page.setDefaultTimeout(18000);
    return { ctx, page, open: () => page.goto(`${base}/?place=chat&lang=${lang}`) };
  }
  const a = await as(alice, 390, "ru", "dark");
  photoAuthor = a.page;
  const b = await as(bob, 1280, "en", "light");
  viewerAccount = b.page;
  const c = await as(carol, 390, "ru", "dark");
  const guest = await browser.newContext();
  assert.equal((await guest.request.get(base + storyRoute)).status(), 401);
  await guest.close();
  console.log("Opening Circle with test accounts");
  await a.open();
  await a.page
    .getByRole("button", { name: /VVVion Agent/ })
    .first()
    .waitFor();
  await a.page.getByText("Проверочное сообщение", { exact: true }).first().waitFor();
  const mobileNav = a.page.locator(".circle-nav");
  const chatTab = mobileNav.locator('[data-tour="place-chat"]');
  const feedTab = mobileNav.locator('[data-tour="place-feed"]');
  const allTiles = () => mobileNav.locator(".circle-nav-tile").evaluateAll((tiles) =>
    tiles.map((tile) => {
      const value = getComputedStyle(tile).transform;
      return value === "none" ? 0 : new DOMMatrix(value).m42;
    }),
  );
  const targetRects = () => mobileNav.locator("button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return [x, y, width, height];
    }),
  );
  await mobileNav.waitFor();
  await a.page.waitForFunction(() => getComputedStyle(
    document.querySelector(".circle-nav [aria-current=page] .circle-nav-tile")
  ).transform === "matrix(1, 0, 0, 1, 0, -5)");
  assert.deepEqual(await allTiles(), [-5, 0, 0, 0, 0]);
  const rects = await targetRects();
  await feedTab.click();
  await mobileNav.locator('[data-tour="place-feed"][aria-current=page]').waitFor();
  await a.page.waitForFunction(() => {
    const [chat, feed] = document.querySelectorAll(".circle-nav-tile");
    return getComputedStyle(chat).transform === "none"
      && getComputedStyle(feed).transform === "matrix(1, 0, 0, 1, 0, -5)";
  });
  assert.deepEqual(await allTiles(), [0, -5, 0, 0, 0]);
  assert.deepEqual(await targetRects(), rects);
  await a.page.emulateMedia({ reducedMotion: "reduce" });
  await chatTab.click();
  assert.deepEqual(await allTiles(), [0, 0, 0, 0, 0]);
  await a.page.emulateMedia({ reducedMotion: "no-preference" });
  console.log("Mobile Circle: active tile lifts 5px and returns; hitboxes stay fixed; reduced motion works.");
  const png = Buffer.from(
    await a.page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 72;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#8778ad";
      ctx.fillRect(0, 0, 64, 72);
      ctx.fillStyle = "#ffc274";
      ctx.fillRect(8, 8, 48, 56);
      return canvas.toDataURL().split(",")[1];
    }),
    "base64",
  );
  const headers = (mime) => ({ origin: base, "content-type": mime });
  const onPublish = (page) =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === storyRoute && response.request().method() === "POST",
    );
  const healthyList = async (context) => {
    const response = await context.request.get(base + storyRoute);
    const data = await response.json();
    assert.equal(response.status(), 200, JSON.stringify(data));
    return data.stories;
  };
  const stripe = (page) => page.locator("[data-circle-stories]");
  const viewer = (page) => page.locator(".vv-story-viewer");
  console.log("Publishing photo through the mobile UI");
  let releaseUpload;
  const uploadGate = new Promise((resolve) => { releaseUpload = resolve; });
  await a.page.route(`**${storyRoute}`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await uploadGate;
    return route.continue();
  });
  const pngUpload = onPublish(a.page);
  void pngUpload.catch(() => undefined);
  await stripe(a.page).getByRole("button", { name: "Добавить сторис" }).click();
  await a.page.locator('input[type="file"][aria-label="Файл сторис"]').setInputFiles({
    name: "fixture.png",
    mimeType: "image/png",
    buffer: png,
  });
  await a.page.getByRole("button", { name: "Опубликовать" }).click();
  try { await a.page.locator('.vv-stories-ring[data-state="upload"]').waitFor({ timeout: 4000 }); } finally { releaseUpload(); }
  const uploaded = await pngUpload;
  await a.page.unroute(`**${storyRoute}`);
  assert.equal(uploaded.status(), 201);
  await stripe(a.page).getByRole("button", { name: "Моя сторис" }).waitFor();
  const photos = (await healthyList(a.ctx)).filter((story) => story.author.id === alice.id);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].kind, "photo");
  const photo = photos[0].id;
  assert.ok(photo);
  // 48×64, 1.5 s of local solid color, VP8 WebM. No third-party source or codec tool needed at test time.
  const videoBytes = Buffer.from(
    "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJxEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggJb7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuNy4xMDNXQYxMYXZmNjEuNy4xMDNEiYhAl3AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIxgQuMo7+hpqcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QO5rKA4JCwgTC6gUCagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYxLjcuMTAzc3PWY8CLY8WIxgQuMo7+hppnyKFFo4dFTkNPREVSRIeUTGF2YzYxLjE5LjEwMSBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjUwMDAwMDAwMAAfQ7Z1QLLngQCjtYEAAIDQAgCdASowAEAAAEcIhYWIhYSIAgICdPJmujR5vxZ3wJv/0mz/+k2f/0mz5IvY9rgAo5aBAPoA0QEAARAQABgAGFgv9AAIlAAAo5aBAfQA0QEAARAQABgAGFgv9AAIlAAAo5aBAu4A0QEAARAQABgAGFgv9AAIlAAAo5aBA+gA0QEAARAQABgAGFgv9AAIlAAAo5aBBOIA0QEAARAQABgAGFgv9AAIlAAAHFO7a5G7j7OBALeK94EB8YIBo/CBAw==",
    "base64",
  );
  const created = await a.ctx.request.post(base + storyRoute, {
    data: videoBytes,
    headers: headers("video/webm"),
  });
  const videoBody = await created.json();
  assert.ok(created.ok(), JSON.stringify(videoBody));
  const video = videoBody.id;
  assert.ok(video);
  const cardsForNonFriend = await healthyList(c.ctx);
  assert.equal(cardsForNonFriend.filter((story) => story.author.id === alice.id).length, 2);
  assert.equal((await c.ctx.request.get(base + `${storyRoute}/${photo}/views`)).ok(), false);
  const ranged = await c.ctx.request.get(base + `${storyRoute}/${video}`, {
    headers: { range: "bytes=0-31" },
  });
  assert.equal(ranged.status(), 206);
  assert.equal((await ranged.body()).length, 32);
  assert.match(ranged.headers()["content-range"], /^bytes 0-31\//);
  console.log("Opening the two stories on desktop");
  await b.open();
  await b.page.bringToFront();
  const unseen = stripe(b.page)
    .getByRole("button", { name: /New story.*Alice/i })
    .first();
  await unseen.waitFor();
  if (process.env.STORIES_SCREENSHOTS) {
    await a.page.screenshot({ path: join(process.env.STORIES_SCREENSHOTS, "circle-mobile.png") });
    await b.page.screenshot({ path: join(process.env.STORIES_SCREENSHOTS, "circle-desktop.png") });
  }
  await unseen.click();
  const photoView = viewer(b.page).locator('img[src$="/' + photo + '"]');
  const videoView = viewer(b.page).locator('video[src$="/' + video + '"]');
  await videoView.waitFor({ timeout: 15000 });
  await b.page.waitForFunction((id) => {
    const element = document.querySelector(`.vv-story-viewer video[src$="/${id}"]`);
    return element?.readyState >= 2;
  }, video);
  await photoView.waitFor();
  assert.equal(await photoView.evaluate((el) => el.decode().then(() => el.complete)), true);
  await viewer(b.page).waitFor({ state: "hidden", timeout: 18000 });
  const ownStats = await a.ctx.request.get(base + `${storyRoute}/${photo}/views`);
  assert.equal(ownStats.status(), 200);
  const stats = await ownStats.json();
  assert.equal(stats.count, 1);
  assert.equal(stats.recent[0]?.id, bob.id);
  const repeat = await b.ctx.request.post(base + `${storyRoute}/${photo}/view`, {
    headers: { origin: base },
  });
  assert.ok(repeat.ok());
  assert.equal(
    (await (await a.ctx.request.get(base + `${storyRoute}/${photo}/views`)).json()).count,
    1,
  );
  console.log("Checking mobile swipe and public link as a guest");
  await c.page.emulateMedia({ reducedMotion: "reduce" });
  await c.open();
  await stripe(c.page).getByRole("button", { name: /Новая сторис.*Alice/ }).click();
  assert.equal(await viewer(c.page).getAttribute("data-story-id"), video);
  await c.page.locator(".vv-story-media").evaluate((node) => {
    const first = new Touch({ identifier: 1, target: node, clientX: 250, clientY: 300 });
    const last = new Touch({ identifier: 1, target: node, clientX: 90, clientY: 304 });
    node.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [first] }));
    node.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [last] }));
  });
  await viewer(c.page).locator('img[src$="/' + photo + '"]').waitFor();
  await c.page.keyboard.press("ArrowLeft");
  await viewer(c.page).locator('video[src$="/' + video + '"]').waitFor();
  await c.page.keyboard.press("Escape");

  const publicToken = await a.ctx.request.post(base + `${storyRoute}/${photo}/share`, {
    headers: { origin: base },
  });
  assert.ok(publicToken.ok(), await publicToken.text());
  const capability = (await publicToken.json()).token;
  assert.ok(capability);
  const g = await as(null, 390, "en", "dark");
  await g.page.emulateMedia({ reducedMotion: "reduce" });
  await g.page.goto(base + `/story/${photo}?lang=en#${capability}`);
  const guestPhoto = viewer(g.page).locator('img[src*="view=media"]');
  await guestPhoto.waitFor();
  assert.equal(await guestPhoto.evaluate((el) => el.decode().then(() => el.complete)), true);
  assert.equal(await viewer(g.page).getByRole("button", { name: "Reply", exact: true }).count(), 0);
  assert.equal((await g.ctx.request.get(base + `${storyRoute}/${photo}`)).status(), 401);
  await g.ctx.close();
  console.log("Opening a shared link and replying privately");
  await b.page.goto(base + "/?place=chat&lang=en&story=" + photo);
  await viewer(b.page).locator('img[src$="/' + photo + '"]').waitFor();
  await viewer(b.page).getByRole("button", { name: "Reply", exact: true }).click();
  await b.page.getByRole("textbox", { name: "Reply to story" }).fill("A private test story reply");
  await b.page.getByRole("button", { name: "Send reply", exact: true }).click();
  await b.page.getByText("A private test story reply", { exact: false }).first().waitFor();
  await b.page.goto(base + "/?place=chat&lang=en&story=" + expired);
  await b.page.getByText("Story expired or unavailable", { exact: true }).waitFor();
  assert.equal(await viewer(b.page).locator("img, video").count(), 0);
  await a.page.bringToFront();
  await a.page
    .getByRole("button", { name: /^Друзья/ })
    .first()
    .click();
  const friendActions = a.page.getByRole("button", { name: "Действия: Bob" });
  const blockFriend = a.page.getByRole("button", { name: "Заблокировать", exact: true });
  await friendActions.click();
  await blockFriend.waitFor();
  await a.page.keyboard.press("Escape");
  await blockFriend.waitFor({ state: "hidden" });
  await friendActions.click();
  await blockFriend.click();
  await a.page.getByRole("button", { name: "Да, заблокировать", exact: true }).click();
  for (let i = 0; i < 15; i++) {
    const response = await b.ctx.request.get(base + `${storyRoute}/${photo}`);
    if (response.status() === 404) break;
    if (i === 14) assert.fail("A former friend can still fetch private story media after block");
    await delay(300);
  }
  assert.equal(
    (await healthyList(b.ctx)).some((story) => story.author.id === alice.id),
    false,
  );
  assert.equal(
    (await healthyList(c.ctx)).some((story) => story.author.id === alice.id),
    true,
  );
  const deleted = await a.ctx.request.delete(base + `${storyRoute}/${photo}`, {
    headers: { origin: base },
  });
  assert.ok(deleted.ok());
  assert.equal((await c.ctx.request.get(base + `${storyRoute}/${photo}`)).status(), 404);
  console.log(
    "Circle stories: mobile publishing, desktop playback, member visibility, unique views, block, owner deletion, and existing messages.",
  );
} catch (error) {
  if (process.env.STORIES_SCREENSHOTS) {
    for (const [name, page] of [
      ["mobile", photoAuthor],
      ["desktop", viewerAccount],
    ]) {
      await page
        ?.screenshot({
          path: join(process.env.STORIES_SCREENSHOTS, `failure-${name}.png`),
          timeout: 2000,
        })
        .catch(() => undefined);
    }
  }
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(data, { recursive: true, force: true });
}
