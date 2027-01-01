// CI only, beside the smoke containers: a file sent over a bad connection. It lives in one place, survives lost pieces and arrives once.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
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
    // A piece of the file is raw bytes; everything else is a word in JSON.
    if (route.request().headers()["content-type"] !== "application/octet-stream") return route.continue();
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
  const made = "```html\n<!doctype html><title>Кофейня у парка</title><body><h1>Кофе</h1><p>" + "Свежая обжарка каждый день. ".repeat(12) + "</p></body>\n```";
  sql(`insert into saved_chats (id, user_id, title, created_at, updated_at, messages) values ('smoke-chat-0009','smoke-f1','Сайт кофейни', now(), now(), '${JSON.stringify([{ id: "m-91", role: "user", content: "Сделай сайт", createdAt: 1 }, { id: "m-92", role: "assistant", content: made, createdAt: 2, model: "m" }])}')`);
  const shelf = await api("projects"), page9 = shelf.items.find((item) => item.title === "Кофейня у парка");
  assert.deepEqual([page9.kind, page9.chat, page9.saved, page9.versions], ["html", "Сайт кофейни", false, 1]);
  assert.match((await api(`projects?item=${encodeURIComponent(page9.key)}`)).code, /Свежая обжарка/);
  assert.match((await api("projects", { action: "share", key: page9.key })).url, /\/w\/[\w-]+$/);
  await api("projects", { action: "rename", key: page9.key, title: "Кофейня" });
  const named9 = (await api("projects")).items.find((item) => item.key === page9.key);
  assert.deepEqual([named9.title, named9.saved, Boolean(named9.link)], ["Кофейня", true, true]);
  assert.equal((await api("projects", { action: "revise", key: page9.key, wish: "Добавь меню" })).chatId, "smoke-chat-0009");
  await api("projects", { action: "drop", key: page9.key });
  assert.deepEqual((await api("projects?part=forge")).projects, []);
  sql("delete from saved_chats where id = 'smoke-chat-0009'");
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

  step("cards of musicians, and a pull down that refreshes the page");
  const face = readFileSync("public/icon-512.png").toString("base64");
  sql(`insert into disk_files (id, user_id, name, mime, bytes, kind, data) values ('smoke-song-1','smoke-f1','Прибой - Северный ветер.mp3','audio/mpeg',30,'audio','${Buffer.from("not really a song, thirty byte").toString("base64")}'), ('smoke-song-2','smoke-f1','Айгерим - Полночь.mp3','audio/mpeg',30,'audio','${Buffer.from("not really a song, thirty byte").toString("base64")}');
insert into music_artists (key, name, title, about, url, image, genres, found, photo, photo_type, photo_at, fans, albums) values
 ('прибой','Прибой','Прибой','${"Группа играет мелодичный рок у моря с 2009 года. ".repeat(8)}','https://ru.wikipedia.org/wiki/X','https://upload.wikimedia.org/x.png','["рок","инди"]',true,'${face}','image/png',now(),1240000,7),
 ('айгерим','Айгерим','Айгерим','Певица из Алматы.','','','["поп"]',true,'','',null,0,0)`);
  const hand = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "ru-RU", serviceWorkers: "block" });
  await hand.addCookies(await context.cookies());
  const phone = await hand.newPage();
  phone.setDefaultTimeout(20_000);
  phone.on("pageerror", (error) => problems.push(error.message));
  mkdirSync("/tmp/shots", { recursive: true });
  await phone.goto(new URL("/c/play?lang=ru", base).href);
  await phone.getByRole("tab", { name: "Слушальня" }).or(phone.getByRole("button", { name: "Слушальня" })).first().click();
  await phone.getByRole("button", { name: "Моя музыка" }).click();
  const person = phone.locator(".ls-face", { hasText: "Прибой" });
  await person.waitFor();
  await person.scrollIntoViewIfNeeded();
  await phone.waitForTimeout(700);
  await phone.screenshot({ path: "/tmp/shots/artists.png" });
  await person.click();
  await phone.locator(".mz-card .mz-about").waitFor();
  await phone.locator(".mz-tracks").getByText("Северный ветер").waitFor();
  assert.ok((await phone.locator(".mz-photo img").evaluate((image) => image.naturalWidth)) >= 512);
  await phone.waitForTimeout(700);
  // The styles of the AI chat once turned this sheet into a row: both live in one app, so they are checked together.
  await phone.addStyleTag({ content: readFileSync("src/components/yaronetic/artifacts.css", "utf8") });
  const boxes = await phone.evaluate(() => [".mz-hero", ".mz-play", ".mz-tracks", ".mz-panel"].map((name) => document.querySelector(name).getBoundingClientRect()).map(({ top, width }) => [Math.round(top), Math.round(width)]));
  assert.ok(boxes.every(([top, width], at) => width > 300 && (!at || top > boxes[at - 1][0])), JSON.stringify(boxes));
  await phone.screenshot({ path: "/tmp/shots/artist-card.png" });
  await phone.getByRole("button", { name: "Любимый исполнитель" }).click();
  await phone.waitForTimeout(600);
  assert.equal((await api(`music?what=artist&name=${encodeURIComponent("Прибой")}`)).liked, true);
  assert.equal((await api("music?what=library")).artists[0].name, "Прибой");

  step("a notification reaches the phone at any hour, also when the site is open somewhere");
  sql("insert into session (id, token, \"userId\", \"expiresAt\", \"updatedAt\") values ('smoke-f2-s','smoke-files-session-token-00000002','smoke-f2', now() + interval '1 day', now())");
  const cookie2 = (await serializeSignedCookie(COOKIE, "smoke-files-session-token-00000002", "disposable-smoke-test-secret-not-for-production")).split(";")[0];
  const as2 = async (path, body) => { const answer = await fetch(new URL(`/api/mobile/v1/${path}`, base), { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { cookie: cookie2, origin: "https://vvvion.space", "x-vvvion-app": "1", ...(body ? { "content-type": "application/json", "idempotency-key": crypto.randomUUID() } : {}) } }); const json = await answer.json(); assert.ok(answer.ok, `${path} ${answer.status} ${JSON.stringify(json)}`); return json; };
  const heard = [];
  const lineEnd = new AbortController();
  const line = await fetch(new URL("/api/mobile/v1/notices?tz=Asia/Almaty", base), { headers: { cookie, accept: "text/event-stream", "x-vvvion-app": "1" }, signal: lineEnd.signal });
  assert.equal(line.status, 200);
  void (async () => { let text = ""; for await (const part of line.body.pipeThrough(new TextDecoderStream())) { text += part; for (let at; (at = text.indexOf("\n\n")) >= 0;) { const block = text.slice(0, at); text = text.slice(at + 2); if (block.includes("event: notice")) heard.push(JSON.parse(block.split("data: ")[1])); } } })().catch(() => undefined);
  const hears = async (test, what) => { for (let i = 0; i < 80; i += 1) { const found = heard.find(test); if (found) return found; await page.waitForTimeout(250); } assert.fail(`${what}: ${JSON.stringify(heard)}`); };
  sql("delete from user_presence where user_id = 'smoke-f1'");
  await as2("circle/act", { action: "send", roomId: ROOM, text: "Ты где?" });
  const word = await hears((row) => row.id === `msg:${ROOM}`, "a message");
  assert.deepEqual([word.title, word.channel, word.quiet], ["Boris", "messages", undefined]);
  heard.length = 0;
  sql("insert into user_presence (user_id, last_seen_at) values ('smoke-f1', now()) on conflict (user_id) do update set last_seen_at = now()");
  await as2("circle/act", { action: "send", roomId: ROOM, text: "Ау" });
  assert.equal((await hears((row) => row.id === `msg:${ROOM}`, "a message to someone who is on the site")).seen, "1");
  heard.length = 0;
  assert.equal(sql("select time_zone || quiet_from || quiet_to from push_settings where user_id = 'smoke-f1'"), "Asia/Almaty00");
  await api("account", { action: "push-test" });
  await hears((row) => row.test === "1", "the trial");
  await api("circle/act", { action: "mute", roomId: ROOM, on: true });
  await api("circle/act", { action: "pin", roomId: ROOM, on: true });
  heard.length = 0;
  await as2("circle/act", { action: "send", roomId: ROOM, text: "Без звука" });
  await page.waitForTimeout(1_500);
  assert.equal(heard.length, 0, "a muted chat is silent");
  let mine = (await api("circle/rooms")).rooms.find((row) => row.id === ROOM);
  assert.deepEqual([mine.pinned, mine.muted, mine.unread > 0], [true, true, true]);
  await api("circle/act", { action: "drop", roomId: ROOM });
  assert.equal((await api("circle/rooms")).rooms.some((row) => row.id === ROOM), false, "a removed chat stays away");
  await as2("circle/act", { action: "send", roomId: ROOM, text: "Вернись" });
  mine = (await api("circle/rooms")).rooms.find((row) => row.id === ROOM);
  assert.equal(mine.unread, 1);
  await api("circle/act", { action: "mute", roomId: ROOM, on: false });
  lineEnd.abort();

  step("a conversation is the same on every device");
  const web = await context.newPage();
  web.setDefaultTimeout(20_000);
  sql(`insert into saved_chats (id, user_id, title, created_at, updated_at, messages) values ('smoke-sync-001','smoke-f1','Общий чат', now(), now(), '[{"id":"s-q1","role":"user","content":"Первый вопрос","createdAt":1},{"id":"s-a1","role":"assistant","content":"Первый ответ","createdAt":2}]')`);
  await web.goto(new URL("/?chat=smoke-sync-001&lang=ru", base).href);
  await web.getByText("Первый ответ").first().waitFor();
  // The phone adds a turn by its own clock, then takes the first one away; the open tab follows.
  sql(`update saved_chats set messages = messages || '[{"id":"s-q2","role":"user","content":"Вопрос с телефона","createdAt":3},{"id":"s-a2","role":"assistant","content":"Ответ на телефон","createdAt":4}]', updated_at = updated_at - interval '10 minutes' where id = 'smoke-sync-001'`);
  await web.getByText("Ответ на телефон").first().waitFor({ timeout: 40_000 });
  await api("ai/act", { action: "delete-message", chatId: "smoke-sync-001", messageId: "s-a1" });
  await web.getByText("Первый ответ").first().waitFor({ state: "detached", timeout: 40_000 });
  await api("ai/act", { action: "delete", chatId: "smoke-sync-001" });
  await web.getByText("Ответ на телефон").first().waitFor({ state: "detached", timeout: 40_000 });
  await web.reload();
  await web.waitForTimeout(4_000);
  assert.equal(sql("select count(*) from saved_chats where id = 'smoke-sync-001'"), "0", "a deleted conversation does not come back from the copy of a browser");
  const list = await api("ai/chats");
  assert.equal((await api(`ai/chats?stamp=${list.stamp}`)).same, true);
  await web.close();

  step("the loupe looks everywhere");
  const places = await api("search");
  assert.ok(places.services.length >= 9 && places.services.every((row) => row.cover.startsWith("/services/") && row.path.startsWith("/?place=services&svc=")));
  assert.equal((await fetch(new URL("/api/mobile/v1/search?q=по", base), { headers: { "x-vvvion-app": "1" } }).then((row) => row.json())).groups.length, 0);
  sql(`insert into saved_chats (id, user_id, title, created_at, updated_at, messages) values ('smoke-chat-0012','smoke-f1','Рецепты', now(), now(), '[{"id":"m-1","role":"user","content":"Как сварить северный кофе с кардамоном?","createdAt":1}]')`);
  const found = await api(`search?q=${encodeURIComponent("север")}`);
  assert.ok(["ai", "music"].every((kind) => found.groups.some((group) => group.kind === kind)), JSON.stringify(found.groups.map((group) => group.kind)));
  assert.match(found.groups.find((group) => group.kind === "ai").items[0].note, /северный кофе/);
  assert.equal((await api(`search?q=${encodeURIComponent("ghb,jq")}`)).turned, "прибой");
  assert.equal((await api(`search?q=${encodeURIComponent("Boris")}`)).groups[0].items[0].person.name, "Boris");
  assert.ok((await api(`search?q=${encodeURIComponent("кофейня")}&kind=projects`)).groups[0].items.length > 0);
  await phone.goto(new URL("/?place=feed&lang=ru", base).href);
  await phone.locator("[data-circle] header").getByRole("button", { name: "Поиск по VVVion" }).click();
  await phone.locator("[data-search] .gs-grid button").first().waitFor();
  await phone.waitForTimeout(400);
  await phone.screenshot({ path: "/tmp/shots/search-empty.png" });
  await phone.getByRole("combobox").fill("север");
  await phone.locator(".gs-list mark").first().waitFor();
  await phone.getByText("Северный ветер").first().waitFor();
  await phone.waitForTimeout(400);
  await phone.screenshot({ path: "/tmp/shots/search-found.png" });
  await phone.getByRole("combobox").fill("погода");
  await phone.getByRole("option", { name: /Погода/ }).first().click();
  await phone.waitForURL(/svc=weather/);

  await phone.goto(new URL("/projects?lang=ru", base).href);
  await phone.getByText("Кофейня").first().waitFor();
  await phone.waitForTimeout(500);
  sql("update saved_artifacts set title = 'Кофейня обновилась' where id = 'smoke-a1'");
  const touch = await hand.newCDPSession(phone);
  const finger = (type, y) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 200, y }] });
  await finger("touchStart", 240);
  for (let y = 260; y <= 560; y += 20) { await finger("touchMove", y); await phone.waitForTimeout(12); }
  await phone.screenshot({ path: "/tmp/shots/pull.png" });
  await finger("touchEnd");
  await phone.getByText("Кофейня обновилась").first().waitFor();
  await phone.waitForTimeout(600);
  assert.equal(await phone.locator(".pr-mark").getAttribute("data-on"), null, "the mark goes away");
  await hand.close();
  assert.deepEqual(problems, []);
  console.log("Files over a bad connection: preview before sending, one message, text meanwhile, no leftovers; artifacts from Forge open.");
} finally {
  await browser.close();
}
