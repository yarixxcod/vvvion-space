// CI only, beside the smoke containers: a file sent over a bad connection. It lives in one place, survives lost pieces and arrives once.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { serializeSignedCookie } from "better-call";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:18080/"));
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname));
const COOKIE = "__Host-grok-auth.session_token";
const sql = (text) => execFileSync("docker", ["exec", "-i", "smoke-db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "vvvion", "-d", "vvvion", "-AtX"], { input: text, encoding: "utf8" }).trim();
const step = (name) => console.log(`step ${name}`);
const ROOM = "7d0c5a52-6f0e-4b0e-9a55-1f3f7f0c1a11";

sql(`insert into "user" (id, name, email, "emailVerified") values ('smoke-f1','Anna','f1@example.test',true), ('smoke-f2','Boris','f2@example.test',true);
insert into session (id, token, "userId", "expiresAt", "updatedAt") values ('smoke-f1-s','smoke-files-session-token-00000001','smoke-f1', now() + interval '1 day', now());
insert into user_interests (user_id, topics, tone, skipped) values ('smoke-f1','','clear',true);
insert into friend_links (from_id, to_id, status) values ('smoke-f1','smoke-f2','accepted');
insert into rooms (id, kind, dm_key, created_by) values ('${ROOM}','dm','smoke-f1:smoke-f2','smoke-f1');
insert into room_members (room_id, user_id) values ('${ROOM}','smoke-f1'), ('${ROOM}','smoke-f2');
insert into saved_artifacts (id, user_id, source_key, title, kind, versions, auto) values ('smoke-a1','smoke-f1','forge:smokeproject1','Кофейня','html','[{"messageId":"","at":1,"code":"<h1>Меню</h1>"}]',true);`);

const cookie = (await serializeSignedCookie(COOKIE, "smoke-files-session-token-00000001", "disposable-smoke-test-secret-not-for-production")).split(";")[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU", serviceWorkers: "block" });
  await context.addCookies([{ name: COOKIE, value: cookie.slice(COOKIE.length + 1), domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy/.test(message.text())) problems.push(message.text().slice(0, 300)); });
  let chunks = 0;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/circle-file", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.op !== "chunk") return route.continue();
    chunks += 1;
    if (chunks === 1) return route.abort("connectionreset");
    if (chunks === 2) await held;
    return route.continue();
  });
  await page.goto(new URL(`/?place=chat&room=${ROOM}&lang=ru`, base).href);
  const form = page.locator("form[data-circle-thread-composer]");
  await form.waitFor();

  step("a tap on a picked file shows it");
  const text = "systemctl restart ssh\nsecond line";
  await page.locator("#circle-file").setInputFiles({ name: "ssh-fix-commands.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
  await form.locator(".ft-open").click();
  const sheet = page.getByRole("dialog", { name: "ssh-fix-commands.txt" });
  await sheet.getByText("systemctl restart ssh").waitFor();
  await sheet.getByRole("button", { name: "Закрыть" }).click();
  await sheet.waitFor({ state: "hidden" });

  step("on its way the file is only in the message");
  await form.locator("button[type=submit]").click();
  const ring = page.locator("[data-circle-message] .pgr");
  await ring.waitFor();
  assert.equal(await form.locator(".ft").count(), 0, "nothing is left above the field");
  assert.equal(await ring.evaluate((node) => getComputedStyle(node).boxShadow), "none", "no square around the circle");
  await page.locator("[data-circle-message]").getByText("Ждёт сеть").waitFor();

  step("a text goes out meanwhile");
  await form.locator("textarea").fill("Лови файл");
  await form.locator("button[type=submit]").click();
  await page.locator("[data-circle-message]").getByText("Лови файл").waitFor();
  for (let i = 0; i < 60 && sql(`select count(*) from room_messages where room_id = '${ROOM}' and body = 'Лови файл'`) !== "1"; i += 1) await page.waitForTimeout(250);
  assert.equal(sql(`select count(*) from room_messages where room_id = '${ROOM}' and body = 'Лови файл'`), "1");

  step("the file arrives once");
  release();
  await ring.waitFor({ state: "detached" });
  await page.waitForTimeout(1_500);
  assert.equal(await page.locator("[data-circle-message]").count(), 2);
  assert.equal(await form.locator(".ft").count(), 0);
  assert.equal(sql(`select count(*) || ':' || sum(size) from room_files where room_id = '${ROOM}'`), `1:${Buffer.byteLength(text)}`);
  const card = page.locator("[data-circle-message] [data-room-file]");
  await card.locator(".fc-code").getByText("systemctl restart ssh").waitFor();
  await card.locator(".fc-open").click();
  await page.getByRole("dialog", { name: "ssh-fix-commands.txt" }).getByText("second line").waitFor();
  await page.keyboard.press("Escape");

  step("the chat has a panel with everything sent, and only real promises about safety");
  await page.getByRole("button", { name: "О чате и файлы" }).click();
  const about = page.getByRole("complementary", { name: "О чате и файлы" });
  await about.getByRole("button", { name: /ssh-fix-commands\.txt/ }).waitFor();
  assert.equal(await about.getByText(/E2EE|сквозн/i).count(), 0);
  await about.getByRole("button", { name: "Закрыть" }).click();
  await about.waitFor({ state: "detached" });

  step("the private room opens, keeps a note and shows it in the list");
  await page.goto(new URL("/?place=chat&lang=ru", base).href);
  await page.getByRole("button", { name: /Избранное/ }).click();
  await form.locator("textarea").fill("Чек-лист релиза");
  await form.locator("button[type=submit]").click();
  await page.locator("[data-circle-message]").getByText("Чек-лист релиза").waitFor();
  for (let i = 0; i < 60 && sql("select count(*) from room_messages m join rooms r on r.id = m.room_id where r.dm_key = 'self:smoke-f1'") !== "1"; i += 1) await page.waitForTimeout(250);
  assert.equal(sql("select body from room_messages m join rooms r on r.id = m.room_id where r.dm_key = 'self:smoke-f1'"), "Чек-лист релиза");
  await page.getByRole("button", { name: "К списку" }).click();
  await page.getByRole("button", { name: /Избранное.*Чек-лист релиза/s }).waitFor();
  await page.getByRole("button", { name: "Файлы", exact: true }).click();
  await page.getByRole("button", { name: "Документы", exact: true }).click();
  const kept = page.locator(".ms-file", { hasText: "ssh-fix-commands.txt" }).first();
  await kept.getByText(/Boris/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
  await kept.getByRole("button", { name: /Показать в чате/ }).click();
  await page.locator("[data-circle-message]", { hasText: "ssh-fix-commands.txt" }).first().waitFor();

  step("the native app gets the same chats through the mobile API");
  const api = async (path, body) => {
    const answer = await fetch(new URL(`/api/mobile/v1/${path}`, base), {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { cookie, origin: "https://vvvion.space", "x-vvvion-app": "1", ...(body ? { "content-type": "application/json", "idempotency-key": crypto.randomUUID() } : {}) },
    });
    const json = await answer.json();
    assert.equal(answer.status, 200, `${path}: ${JSON.stringify(json)}`);
    return json;
  };
  const all = await api("circle/shelf?tab=files");
  assert.ok(all.items.some((item) => item.name === "ssh-fix-commands.txt" && item.room && item.roomId), "files of all chats");
  const place = await api("storage", { action: "disk-folder", name: "Документы" });
  const stored = await fetch(new URL(`/api/mobile/v1/storage/upload?place=disk&folder=${place.id}&name=${encodeURIComponent("план.txt")}`, base), {
    method: "POST", body: "Привет, это проверка хранилища", headers: { cookie, origin: "https://vvvion.space", "x-vvvion-app": "1", "content-type": "application/octet-stream" },
  });
  assert.equal(stored.status, 200, await stored.clone().text());
  const inside = await api(`storage?place=disk&folder=${place.id}`);
  assert.deepEqual([inside.items.length, inside.items[0].name, inside.crumbs[0].name], [1, "план.txt", "Документы"]);
  await api("storage", { action: "disk-rename", id: inside.items[0].id, name: "план 2.txt" });
  await api("storage", { action: "disk-move", ids: [inside.items[0].id], folder: null });
  assert.ok((await api("storage?place=find&q=план")).items.some((item) => item.name === "план 2.txt" && item.parent === null));
  assert.match((await api("storage", { action: "disk-share" })).url, /\/d\/[\w-]+$/);
  await api("storage", { action: "disk-delete", ids: [inside.items[0].id, place.id] });
  assert.equal((await api("storage?place=disk")).items.filter((item) => item.id === place.id).length, 0);
  assert.equal((await api("storage?place=mega")).active, false);
  const home = await api("circle/rooms");
  assert.deepEqual(home.rooms.map((room) => [room.title, Boolean(room.saved)]).sort(), [["Boris", false], ["Избранное", true]]);
  const sent = await api("circle/act", { action: "send", roomId: ROOM, text: "Из приложения" });
  await api("circle/act", { action: "react", roomId: ROOM, messageId: sent.id, reaction: "thumbs", on: true });
  const native = (await api(`circle/room?id=${ROOM}`)).rows.at(-1);
  assert.deepEqual([native.body, native.mine, native.sticker, native.reactions[0]?.reaction], ["Из приложения", true, null, "thumbs"]);
  const things = (await api(`circle/shelf?room=${ROOM}&tab=code`)).items;
  assert.equal(things[0].name, "ssh-fix-commands.txt");
  assert.match((await api(`circle/peek?id=${things[0].id}`)).text, /^systemctl restart ssh/);
  assert.equal((await api("circle/find?q=приложения")).rooms.length, 1);
  const packs = (await api("circle/stickers")).packs;
  assert.ok(packs.length > 1 && packs[0].items[0].url.startsWith("/stickers/"));
  const cat = await api("circle/act", { action: "send", roomId: ROOM, sticker: packs[0].items[0].code });
  assert.equal((await api(`circle/room?id=${ROOM}`)).rows.find((row) => row.id === cat.id).sticker.url, packs[0].items[0].url);
  sql(`insert into saved_chats (id, user_id, title, created_at, updated_at, messages) values ('smoke-chat-0001','smoke-f1','Разговор', now(), now(),'[{"id":"m-1","role":"user","content":"Привет","createdAt":1},{"id":"m-2","role":"assistant","content":"Здравствуйте","createdAt":2,"model":"m"}]')`);
  assert.equal((await api("ai/chats")).chats[0].preview, "Здравствуйте");
  await api("ai/act", { action: "rename", chatId: "smoke-chat-0001", title: "Новое имя" });
  const talk = await api("ai/chat?id=smoke-chat-0001");
  assert.deepEqual([talk.title, talk.messages.length, talk.messages[1].text], ["Новое имя", 2, "Здравствуйте"]);

  step("artifacts and Forge");
  await page.goto(new URL("/artifacts?lang=ru", base).href);
  await page.getByText("Страница · Forge").waitFor();
  await page.getByRole("button", { name: /Кофейня/ }).first().click();
  await page.locator(".ap iframe").contentFrame().getByRole("heading", { name: "Меню" }).waitFor();
  const { mkdirSync } = await import("node:fs");
  mkdirSync("/tmp/shots", { recursive: true });
  sql(`insert into members (user_id, role) values ('smoke-f1','admin') on conflict (user_id) do update set role = 'admin'`);
  sql(`insert into disk_folders (id, user_id, name) values ('smokefolder000001','smoke-f1','Документы')`);
  const looks = async (name, path, then) => { try { await page.goto(new URL(path, base).href); await page.waitForTimeout(3500); if (then) { await then(); await page.waitForTimeout(1500); } } catch (error) { console.log(name, String(error).slice(0, 200)); } await page.screenshot({ path: `/tmp/shots/look-${name}.png` }); };
  await looks("projects", "/projects?lang=ru");
  await looks("storage", "/disk?lang=ru");
  await looks("forge", "/forge?lang=ru");
  await looks("files", "/?place=chat&lang=ru", async () => { await page.getByRole("button", { name: "Файлы", exact: true }).click(); await page.waitForTimeout(600); await page.getByRole("button", { name: "Документы", exact: true }).click(); });
  await looks("listen", "/?place=play&lang=ru", async () => { await page.getByText("Слушальня").first().click(); });
  await looks("listen-music", "/?place=play&lang=ru", async () => { await page.getByText("Слушальня").first().click(); await page.waitForTimeout(900); await page.getByRole("button", { name: "Музыка", exact: true }).first().click(); });
  await looks("listen-mine", "/?place=play&lang=ru", async () => { await page.getByText("Слушальня").first().click(); await page.waitForTimeout(900); await page.getByRole("button", { name: "Моя музыка", exact: true }).first().click(); });
  await page.setViewportSize({ width: 1280, height: 800 });
  await looks("wide-projects", "/projects?lang=ru"); await looks("wide-storage", "/disk?lang=ru"); await looks("wide-chat", "/?lang=ru"); await looks("wide-listen", "/?place=play&lang=ru", async () => { await page.getByText("Слушальня").first().click(); });
  await context.clearCookies(); await page.setViewportSize({ width: 390, height: 844 }); await looks("landing", "/?lang=ru"); await looks("login", "/login?lang=ru");
  assert.deepEqual(problems, []);
  console.log("Files over a bad connection: preview before sending, one message, text meanwhile, no leftovers; artifacts from Forge open.");
} finally {
  await browser.close();
}
