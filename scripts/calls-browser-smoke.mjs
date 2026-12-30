// CI only, beside the smoke containers: two browsers call each other for real, a photo is edited, the account answers the app.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { serializeSignedCookie } from "better-call";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:18080/"));
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname));
const COOKIE = "__Host-grok-auth.session_token";
const ROOM = "3a1c5a52-6f0e-4b0e-9a55-1f3f7f0c2b22";
const sql = (text) => execFileSync("docker", ["exec", "-i", "smoke-db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "vvvion", "-d", "vvvion", "-AtX"], { input: text, encoding: "utf8" }).trim();
const step = (name) => console.log(`step ${name}`);
mkdirSync("/tmp/shots", { recursive: true });
sql(`insert into "user" (id, name, email, "emailVerified") values ('smoke-k1','Анна','k1@example.test',true), ('smoke-k2','Борис','k2@example.test',true);
insert into session (id, token, "userId", "expiresAt", "updatedAt") values ('smoke-k1-s','smoke-calls-session-token-00000001','smoke-k1', now() + interval '1 day', now()), ('smoke-k2-s','smoke-calls-session-token-00000002','smoke-k2', now() + interval '1 day', now());
insert into user_interests (user_id, topics, tone, skipped) values ('smoke-k1','','clear',true), ('smoke-k2','','clear',true);
insert into friend_links (from_id, to_id, status) values ('smoke-k1','smoke-k2','accepted');
insert into rooms (id, kind, dm_key, created_by) values ('${ROOM}','dm','smoke-k1:smoke-k2','smoke-k1');
insert into room_members (room_id, user_id) values ('${ROOM}','smoke-k1'), ('${ROOM}','smoke-k2');`);
const cookieOf = async (n) => (await serializeSignedCookie(COOKIE, `smoke-calls-session-token-0000000${n}`, "disposable-smoke-test-secret-not-for-production")).split(";")[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
try {
  const problems = [];
  const person = async (n, before) => {
    const cookie = await cookieOf(n);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU", serviceWorkers: "block", permissions: ["microphone", "camera"] });
    await context.addCookies([{ name: COOKIE, value: cookie.slice(COOKIE.length + 1), domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    if (before) await page.addInitScript(before);
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto(new URL(`/?place=chat&room=${ROOM}&lang=ru`, base).href);
    await page.locator("form[data-circle-thread-composer]").waitFor();
    return { page, cookie };
  };
  let [anna, boris] = await Promise.all([person(1), person(2)]);

  step("a voice call rings and is answered");
  await anna.page.getByRole("button", { name: "Позвонить", exact: true }).click();
  await boris.page.getByRole("dialog", { name: /Входящий звонок: Анна/ }).waitFor();
  await anna.page.getByText("Вызываю").waitFor();
  await boris.page.waitForTimeout(500);
  await boris.page.screenshot({ path: "/tmp/shots/call-incoming.png" });
  await boris.page.getByRole("button", { name: "Ответить", exact: true }).click();
  const answered = Date.now();
  for (const { page } of [anna, boris]) await page.locator(".cl-mid p").filter({ hasText: /^\d:\d\d$/ }).first().waitFor();
  console.log(`::notice title=Call setup::${Date.now() - answered} ms from the answer to the talk`);
  assert.ok(Date.now() - answered < 4_000, "the talk begins at once");
  const heard = await boris.page.evaluate(async () => {
    const audio = document.querySelector(".cl audio");
    const live = new AudioContext();
    const ear = live.createAnalyser();
    live.createMediaStreamSource(audio.srcObject).connect(ear);
    const box = new Float32Array(ear.fftSize);
    for (let i = 0; i < 60; i++) { await new Promise((go) => setTimeout(go, 100)); ear.getFloatTimeDomainData(box); if (box.some((value) => Math.abs(value) > 0.01)) return true; }
    return false;
  });
  assert.equal(heard, true, "the voice arrives");
  await anna.page.screenshot({ path: "/tmp/shots/call-voice.png" });

  step("the camera is turned on in the middle of the talk");
  await anna.page.getByRole("button", { name: "Камера", exact: true }).click();
  await boris.page.waitForFunction(() => { const film = document.querySelector("video.cl-film"); return film && film.videoWidth > 0 && film.currentTime > 0; });
  await boris.page.screenshot({ path: "/tmp/shots/call-video.png" });
  await anna.page.getByRole("button", { name: "Микрофон", exact: true }).click();
  await anna.page.getByRole("button", { name: "Свернуть звонок" }).click();
  await anna.page.locator(".cl-pill").waitFor();
  await anna.page.getByRole("button", { name: "Завершить звонок" }).click();
  await boris.page.getByText("Звонок завершён").waitFor();
  await boris.page.locator(".cl").waitFor({ state: "detached" });
  await boris.page.locator("[data-circle-message]").getByText(/Звонок, \d:\d\d/).waitFor();

  step("a declined call");
  await boris.page.getByRole("button", { name: "Позвонить", exact: true }).click();
  await anna.page.getByRole("button", { name: "Отклонить" }).click();
  await boris.page.getByText("Звонок отклонён").first().waitFor();
  assert.equal(sql("select count(*) from calls where state <> 'ended'"), "0");

  step("the desktop program: its own header, the ring outside of the page and its own engine");
  await boris.page.locator(".cl").waitFor({ state: "detached" });
  const desk = await person(2, () => {
    // What src-tauri/src/site-init.js gives to the page, with the engine of the browser in place of the one of the program.
    window.said = { bars: null, call: null };
    const FEATURES = ["bars", "call", "peer"];
    let pc, mic, lens;
    const tell = (detail) => window.dispatchEvent(new CustomEvent("vv-peer", { detail }));
    const make = (ice) => { pc = new RTCPeerConnection({ iceServers: [] }); pc.onicecandidate = (event) => { if (event.candidate) tell({ type: "ice", candidate: event.candidate.candidate, index: event.candidate.sdpMLineIndex }); }; pc.onconnectionstatechange = () => tell({ type: "state", state: pc.connectionState }); };
    const early = [];
    const ops = {
      async open({ video }) { mic = (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks()[0]; if (video) lens = (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks()[0]; tell({ type: "ready" }); },
      async servers() { make(); },
      async offer() { pc.addTransceiver(mic); pc.addTransceiver(lens ?? "video"); await pc.setLocalDescription(await pc.createOffer()); tell({ type: "offer", sdp: pc.localDescription.sdp }); },
      async remote({ type, sdp }) {
        await pc.setRemoteDescription({ type, sdp });
        for (const item of early.splice(0)) await pc.addIceCandidate(item);
        if (type !== "offer") return;
        for (const line of pc.getTransceivers()) { line.direction = "sendrecv"; await line.sender.replaceTrack(line.receiver.track.kind === "audio" ? mic : lens ?? null); }
        await pc.setLocalDescription(await pc.createAnswer());
        tell({ type: "answer", sdp: pc.localDescription.sdp });
      },
      async ice({ candidate, index }) { const item = { candidate, sdpMLineIndex: index }; if (pc?.remoteDescription) await pc.addIceCandidate(item); else early.push(item); },
      async microphone({ on }) { mic.enabled = on; },
      async camera({ on }) { tell({ type: "camera", on }); },
      async close() { pc?.close(); mic?.stop(); },
    };
    let turn = Promise.resolve();
    window.VvvionDesktop = Object.freeze({ isDesktop: true, platform: "linux", version: "0.7.0", apiVersion: 1, features: FEATURES, has: (name) => FEATURES.includes(name), notify: async () => true, openTorrent: async () => true,
      bars: async (state) => { window.said.bars = state; return true; }, call: async (state) => { window.said.call = state; return true; },
      peer: async (op) => { turn = turn.then(() => ops[op.op]?.(op)).catch((error) => tell({ type: "error", text: String(error) })); return true; } });
  });
  await boris.page.close();
  await desk.page.waitForFunction(() => window.said.bars?.title === "Чаты" && window.said.bars.me?.name === "Борис");
  assert.equal(await desk.page.locator("header[data-site-bar]").first().isVisible(), false, "the header of the program is enough");
  await desk.page.screenshot({ path: "/tmp/shots/desktop-page.png" });
  await anna.page.getByRole("button", { name: "Позвонить", exact: true }).click();
  await desk.page.waitForFunction(() => window.said.call?.phase === "incoming" && window.said.call.name === "Анна");
  await desk.page.evaluate(() => window.dispatchEvent(new CustomEvent("vv-call-act", { detail: { name: "answer" } })));
  await anna.page.locator(".cl-mid p").filter({ hasText: /^\d:\d\d$/ }).first().waitFor();
  await desk.page.waitForFunction(() => window.said.call?.phase === "talking" && window.said.call.since);
  await desk.page.evaluate(() => window.dispatchEvent(new CustomEvent("vv-call-act", { detail: { name: "microphone" } })));
  await anna.page.getByText("Собеседник выключил микрофон").waitFor();
  await desk.page.evaluate(() => window.dispatchEvent(new CustomEvent("vv-call-act", { detail: { name: "end" } })));
  await anna.page.locator(".cl").waitFor({ state: "detached" });
  await desk.page.locator(".cl").waitFor({ state: "detached" });
  await desk.page.getByRole("button", { name: "Позвонить", exact: true }).click();
  await anna.page.getByRole("button", { name: "Ответить", exact: true }).click();
  await desk.page.waitForFunction(() => window.said.call?.phase === "talking");
  await anna.page.getByRole("button", { name: "Завершить", exact: true }).click();
  await desk.page.waitForFunction(() => window.said.call === null);
  await desk.page.close();
  boris = await person(2);

  step("a photo is cut and coloured before it goes");
  await boris.page.locator(".cl").waitFor({ state: "detached" });
  const png = await boris.page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 1600; canvas.height = 1200; const pen = canvas.getContext("2d"); const sky = pen.createLinearGradient(0, 0, 1600, 1200); sky.addColorStop(0, "#e2612d"); sky.addColorStop(1, "#2d6be2"); pen.fillStyle = sky; pen.fillRect(0, 0, 1600, 1200); for (let i = 0; i < 60_000; i++) { pen.fillStyle = `hsl(${(i * 47) % 360} 70% ${30 + (i % 40)}%)`; pen.fillRect((i * 7919) % 1600, (i * 104729) % 1200, 5, 5); } return canvas.toDataURL("image/png").split(",")[1]; });
  await boris.page.locator("#circle-file").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await boris.page.getByRole("button", { name: /Обрезать и украсить/ }).click();
  const editor = boris.page.getByRole("dialog", { name: "Редактор фото" });
  await editor.locator(".cropper-view-box").waitFor();
  await editor.getByRole("button", { name: "1:1" }).click();
  await editor.getByRole("tab", { name: "Эффекты" }).click();
  await editor.getByRole("button", { name: "Чёрно-белое" }).click();
  await boris.page.waitForTimeout(400);
  await boris.page.screenshot({ path: "/tmp/shots/photo-editor.png" });
  const left = await editor.getByRole("button", { name: "Отмена" }).boundingBox();
  assert.ok(left && left.x >= 0, "the whole editor fits the screen");
  await editor.getByRole("button", { name: "Готово" }).click();
  await editor.waitFor({ state: "detached" });
  await boris.page.locator("form[data-circle-thread-composer] .ft-box img").waitFor();
  const seen = await boris.page.evaluate(async () => { const image = document.querySelector("form[data-circle-thread-composer] .ft-box img"); await image.decode(); const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const pen = canvas.getContext("2d"); pen.drawImage(image, 0, 0); return [image.naturalWidth, image.naturalHeight, ...pen.getImageData(20, 20, 1, 1).data]; });
  assert.equal(seen[0], seen[1], "square");
  assert.ok(seen[2] === seen[3] && seen[3] === seen[4], `grey: ${seen}`);

  step("the photo is shown small and whole, the menu and the admin panel open");
  const smallCopy = anna.page.waitForResponse((answer) => answer.url().includes("small=1"));
  await boris.page.locator("form[data-circle-thread-composer] button[type=submit]").click();
  const copy = await smallCopy;
  assert.deepEqual([copy.status(), copy.headers()["content-type"]], [200, "image/webp"]);
  await anna.page.waitForTimeout(1_500);
  await anna.page.screenshot({ path: "/tmp/shots/chat-phone.png" });
  sql("insert into members (user_id, role) values ('smoke-k1','admin') on conflict (user_id) do update set role = 'admin'");
  const look = async (name, path, width, height, wait) => {
    await anna.page.setViewportSize({ width, height });
    await anna.page.goto(new URL(path, base).href);
    if (wait) await wait(anna.page);
    await anna.page.waitForTimeout(1_800);
    assert.ok(await anna.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scrolling`);
    await anna.page.screenshot({ path: `/tmp/shots/${name}.png` });
  };
  await look("chat-wide", `/?place=chat&room=${ROOM}&lang=ru`, 1440, 900, (page) => page.locator('.mm-rail [data-tour="place-profile"]:visible:not([inert] *)').waitFor());
  assert.equal(await anna.page.locator(".mm-item", { hasText: "Админ" }).count(), 0, "the admin panel is not among the sections");
  await look("wallet", "/c/bank?lang=ru", 390, 844);
  await look("profile-phone", "/?place=profile&lang=ru", 390, 844, (page) => page.locator("[data-circle]").getByRole("button", { name: /^Админ/ }).first().waitFor());
  await look("profile-wide", "/?place=profile&lang=ru", 1280, 800, (page) => page.locator("[data-circle]").getByRole("button", { name: /^Настройки/ }).first().waitFor());
  await look("services-phone", "/?place=services&lang=ru", 390, 844, (page) => page.getByRole("link", { name: /^Video Studio/ }).last().waitFor());
  await look("games", "/c/play?lang=ru", 390, 844);
  await look("admin-phone", "/?place=admin&lang=ru", 390, 844, (page) => page.waitForFunction(() => document.title.startsWith("Админка — ")));
  await look("admin-wide", "/?place=admin&adminTab=watch&lang=ru", 1440, 900, (page) => page.waitForFunction(() => document.title.startsWith("Админка — ")));
  for (const id of ["service", "studio", "inner", "calls", "vpn", "mega", "desk", "servers"]) await look(`admin-${id}`, `/?place=admin&adminTab=${id}&lang=ru`, 1024, 768);
  await look("empty-chat", "/?app=1&new=1&lang=ru", 1440, 900);
  await anna.page.setViewportSize({ width: 390, height: 844 });
  const stranger = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ru-RU", serviceWorkers: "block" })).newPage();
  await stranger.goto(new URL("/?lang=ru", base).href);
  await stranger.locator("#all").scrollIntoViewIfNeeded();
  await stranger.waitForTimeout(600);
  await stranger.locator("#all").screenshot({ path: "/tmp/shots/landing-all.png" });
  await stranger.goto(new URL("/c/shop?lang=en", base).href);
  assert.match(await stranger.locator("main nav a").first().getAttribute("href"), /lang=en/);
  await stranger.waitForTimeout(600);
  await stranger.screenshot({ path: "/tmp/shots/guest-section.png" });
  await stranger.getByRole("link", { name: "Already have an account? Sign in" }).click();
  await stranger.getByRole("button", { name: "Forgot", exact: false }).waitFor();

  step("the app reads and changes the account");
  const api = async (path, body, expect = 200) => {
    const raw = body instanceof Uint8Array;
    const answer = await fetch(new URL(`/api/mobile/v1/${path}`, base), { method: body ? "POST" : "GET", body: raw ? body : body && JSON.stringify(body),
      headers: { cookie: anna.cookie, origin: "https://vvvion.space", "x-vvvion-app": "1", ...(body ? { "content-type": raw ? "image/jpeg" : "application/json", "idempotency-key": crypto.randomUUID() } : {}) } });
    const json = await answer.json();
    assert.equal(answer.status, expect, `${path}: ${JSON.stringify(json)}`);
    return json;
  };
  const account = await api("account");
  assert.equal(account.person.name, "Анна");
  assert.equal(account.mail.email, "k1@example.test");
  assert.equal(account.sessions.filter((item) => item.current).length, 1);
  assert.ok(account.push && account.facts && account.achievements && account.premium, JSON.stringify(Object.keys(account).filter((key) => account[key] == null)));
  assert.equal((await api("account", { action: "name", name: "  Анна\u0000 К  " })).name, "Анна К");
  assert.equal((await api("account", { action: "handle", handle: "anna_k" })).handle, "anna_k");
  await api("account", { action: "handle", handle: "1" }, 422);
  assert.equal((await api("account", { action: "facts", country: "Казахстан", city: "Алматы", birthDate: "2000-02-29" })).city, "Алматы");
  assert.equal((await api("account", { action: "push", preview: true, quietFrom: 1 })).quietFrom, 1);
  await api("account", { action: "password", current: "wrong-password", next: "another-password" }, 422);
  const jpeg = Buffer.from(await anna.page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = 64; canvas.getContext("2d").fillRect(0, 0, 64, 64); return canvas.toDataURL("image/jpeg").split(",")[1]; }), "base64");
  assert.match((await api("avatar", new Uint8Array(jpeg))).image, /^\/api\/avatar\/smoke-k1\?v=\d+$/);
  assert.match((await api("account")).person.image, /^\/api\/avatar\//);

  step("the app signs in without a page");
  // The same work as android/.../chat/Login.kt: the number behind the hash, then the answer in base64.
  const { createHash } = await import("node:crypto");
  const proof = async () => {
    const task = await (await fetch(new URL("/api/captcha", base))).json();
    let number = 0;
    while (createHash("sha256").update(task.salt + number).digest("hex") !== task.challenge) { number++; assert.ok(number <= (task.maxnumber ?? task.maxNumber ?? 1_000_000)); }
    return Buffer.from(JSON.stringify({ algorithm: task.algorithm, challenge: task.challenge, number, salt: task.salt, signature: task.signature })).toString("base64");
  };
  const door = await (await fetch(new URL("/api/mobile/v1/login", base))).json();
  assert.ok("legal" in door && typeof door.google === "boolean");
  const post = async (path, body, headers = {}) => fetch(new URL(path, base), { method: "POST", body: JSON.stringify(body), headers: { origin: new URL(base).origin, "content-type": "application/json", ...headers } });
  const who = { email: "app@example.test", password: "long-password-1" };
  const made = await post("/api/auth/sign-up/email", { ...who, name: "Из приложения" }, { "x-captcha": await proof(), ...(door.legal ? { "x-vvvion-legal-version": door.legal.id } : {}) });
  assert.equal(made.status, 200, await made.clone().text());
  assert.ok(made.headers.getSetCookie().some((line) => line.startsWith("__Host-grok-auth.session_token=")));
  const entered = await post("/api/auth/sign-in/email", who, { "x-captcha": await proof() });
  assert.equal(entered.status, 200, await entered.clone().text());
  assert.equal((await post("/api/auth/sign-in/email", who, { "x-captcha": "not a proof, only a long line" })).status, 400);
  const app = { origin: "https://vvvion.space", "x-vvvion-app": "1" };
  assert.equal((await post("/api/mobile/v1/login", { action: "reset-code", email: who.email, proof: "not a proof, only a long line" }, app)).status, 422);
  assert.equal((await post("/api/mobile/v1/login", { action: "reset", email: who.email, code: "000000", password: "another-password-1", proof: await proof() }, app)).status, 422);
  assert.deepEqual(problems, []);
  console.log("Two browsers talked, saw each other, declined a call; a photo was edited; the account answers the app.");
} catch (error) {
  let n = 0;
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `/tmp/shots/failed-${n++}.png` }).catch(() => undefined);
  throw error;
} finally { await browser.close(); }
