// CI only, beside the smoke containers: accounts made by an older release still work, and the player with playlists runs in a real browser.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:18080/"));
assert.ok(["127.0.0.1", "localhost"].includes(base.hostname));
const SECRET = "disposable-smoke-test-secret-not-for-production";
const COOKIE = "__Host-grok-auth.session_token";
const sql = (text) => execFileSync("docker", ["exec", "-i", "smoke-db", "psql", "-v", "ON_ERROR_STOP=1", "-U", "vvvion", "-d", "vvvion", "-AtX"], { input: text, encoding: "utf8" }).trim();
const step = (name) => console.log(`step ${name}`);

sql(`insert into "user" (id, name, email, "emailVerified") values ('smoke-old','Old','old@example.test',true);
insert into account (id, "accountId", "providerId", "userId", password, "updatedAt") values ('smoke-old-a','smoke-old','credential','smoke-old','${await hashPassword("a long smoke password")}',now());
insert into account (id, "accountId", "providerId", "userId", "updatedAt") values ('smoke-old-x','x-subject','grok-x','smoke-old',now());
insert into session (id, token, "userId", "expiresAt", "updatedAt") values ('smoke-old-s','smoke-old-session-token-000000001','smoke-old', now() + interval '1 day', now());
insert into user_interests (user_id, topics, tone, skipped) values ('smoke-old','','clear',true);`);
const call = (path, init = {}) => fetch(new URL(path, base), { redirect: "manual", ...init, headers: { origin: base.origin, ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers } });

step("session from before the update");
const cookie = (await serializeSignedCookie(COOKIE, "smoke-old-session-token-000000001", SECRET)).split(";")[0];
assert.equal((await (await call("/api/auth/get-session", { headers: { cookie } })).json())?.user?.id, "smoke-old");

step("password");
const puzzle = await (await call("/api/captcha")).json();
let number = 0;
while (createHash("sha256").update(puzzle.salt + number).digest("hex") !== puzzle.challenge) { number += 1; assert.ok(number <= 100_000); }
const proof = Buffer.from(JSON.stringify({ algorithm: puzzle.algorithm, challenge: puzzle.challenge, number, salt: puzzle.salt, signature: puzzle.signature })).toString("base64");
const login = await call("/api/auth/sign-in/email", { method: "POST", headers: { "x-captcha": proof }, body: JSON.stringify({ email: "old@example.test", password: "a long smoke password" }) });
assert.equal(login.status, 200, await login.clone().text());
assert.match(login.headers.get("set-cookie") ?? "", /__Host-grok-auth\.session_token=/);
const wrong = await call("/api/auth/sign-in/email", { method: "POST", body: JSON.stringify({ email: "old@example.test", password: "a long smoke password" }) });
assert.equal(wrong.status, 400, "no sign-in without the captcha");

step("broker keeps its address");
const social = await call("/api/auth/sign-in/social", { method: "POST", body: JSON.stringify({ provider: "grok-x", callbackURL: "/" }) });
assert.equal(social.status, 200, await social.clone().text());
const target = new URL((await social.json()).url);
assert.equal(target.searchParams.get("redirect_uri"), `${base.origin}/api/auth/oauth2/callback/grok-x`);
assert.equal(target.searchParams.get("code_challenge"), null);
const back = await call("/api/auth/oauth2/callback/grok-x?error=access_denied&state=unknown");
assert.equal(back.status, 302, "the registered callback is still served");

step("page headers");
const home = await call("/", { headers: { accept: "text/html" } });
assert.equal(home.headers.get("x-frame-options"), "SAMEORIGIN");
assert.match(home.headers.get("content-security-policy") ?? "", /cdn\.jsdelivr\.net\/npm\/uisfx@/);
await home.body?.cancel();

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU", serviceWorkers: "block" });
  await context.addCookies([{ name: COOKIE, value: cookie.slice(COOKIE.length + 1), domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  await context.addInitScript(() => {
    if (sessionStorage.getItem("smoke")) return;
    sessionStorage.setItem("smoke", "1");
    localStorage.setItem("vvvion.player", JSON.stringify({ items: [1, 2, 3].map((n) => ({ src: `/sounds/message.mp3?n=${n}`, file: `Песня ${n}.mp3` })), index: 0, mode: "mini", repeat: "all", playing: false, saved: Date.now() }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(new URL("/?lang=ru", base).href);
  step("mini player");
  const mini = page.locator("[data-player-mini]");
  await mini.waitFor();
  assert.equal(await mini.getByText("Песня 1", { exact: true }).count(), 1);
  await mini.getByRole("button", { name: "Открыть плеер" }).click();
  const player = page.getByRole("dialog", { name: "Песня 1" });
  await player.waitFor();
  step("queue");
  await player.getByRole("button", { name: "Очередь", exact: true }).click();
  assert.equal(await player.locator(".vv-queue li").count(), 3);
  await player.getByRole("button", { name: /Переставить.*Песня 3/ }).press("ArrowUp");
  assert.deepEqual(await player.locator(".vv-queue li b").allTextContents(), ["Песня 1", "Песня 3", "Песня 2"]);
  step("play");
  await player.getByRole("button", { name: "Слушать", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".vv-queue li[data-current] b")?.textContent !== "Песня 1", undefined, { timeout: 15_000 });
  step("playlists");
  await page.getByRole("button", { name: "Плейлисты", exact: true }).click();
  await page.getByRole("textbox", { name: "Название плейлиста" }).fill("Утро");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /Утро/ }).waitFor();
  assert.equal(sql("select name from music_lists where user_id = 'smoke-old'"), "Утро");
  await page.keyboard.press("Escape");
  await mini.waitFor();
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  sql("delete from \"user\" where id = 'smoke-old'");
}
assert.equal(sql("select count(*) from music_lists"), "0");
console.log("account and player checks passed");
