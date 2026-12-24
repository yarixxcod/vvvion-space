// CI only, beside the smoke containers: a long job on the real page, with the real server and database, without any model.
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
const quote = (value) => `'${(typeof value === "string" ? value : JSON.stringify(value)).replace(/'/g, "''")}'`;
const [WAITS, DONE] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const now = Date.now();
const plan = [{ title: "Найти модели", status: "done" }, { title: "Нарисовать обложку", status: "doing" }];
const search = { id: "a", tool: "web_search", detail: "электросамокаты Алматы", status: "done", at: now, ms: 2100, note: "2", links: [{ title: "Каталог", url: "https://example.com/a" }] };
const question = { id: "1-0-c0", kind: "image_model", prompt: "Самокат на набережной", options: [{ id: "one", label: "Модель Один" }, { id: "two", label: "Модель Два" }] };
const state = { wire: [{ role: "system", content: "s" }, { role: "user", content: "g" }, { role: "assistant", content: null, tool_calls: [] }], pending: [{ id: question.id, name: "generate_image", args: "{\"prompt\":\"x\"}" }], known: [], privateRead: false, memory: false, imageModel: "", drawn: 0, searches: 0, reads: 0, helpers: 0, rounds: 1, reviewed: false, nudged: false, plain: false, failures: 0, seen: {} };
const chat = (id, title, task) => `insert into saved_chats (id, user_id, title, messages, created_at, updated_at) values ('${id}', 'smoke-agent', ${quote(title)}, ${quote([
  { id: `${id}-question`, role: "user", content: "Сравни самокаты", createdAt: now - 60_000 },
  { id: `${id}-answer`, role: "assistant", content: "Взялся за задание. Результат появится здесь.", createdAt: now - 59_000, model: "smoke-model", taskId: task },
])}::jsonb, now(), now());`;
const job = (id, chatId, status, progress, more) => `insert into agent_tasks (id, user_id, chat_id, message_id, model, title, goal, options, status, progress, state, result, finished_at) values
  ('${id}', 'smoke-agent', '${chatId}', '${chatId}-answer', 'smoke-model', 'Сравни самокаты', 'g', '{"cap":1000}'::jsonb, '${status}', ${quote(progress)}::jsonb, ${more});`;

sql(`insert into "user" (id, name, email, "emailVerified") values ('smoke-agent','Agent','agent@example.test',true);
insert into session (id, token, "userId", "expiresAt", "updatedAt") values ('smoke-agent-s','smoke-agent-session-token-00000001','smoke-agent', now() + interval '1 day', now());
insert into user_interests (user_id, topics, tone, skipped) values ('smoke-agent','','clear',true);
${chat("smoke-chat-wait", "Задание с вопросом", WAITS)}
${chat("smoke-chat-done", "Готовое задание", DONE)}
${job(WAITS, "smoke-chat-wait", "waiting", { plan, steps: [search, { id: question.id, tool: "generate_image", detail: "Самокат", status: "waiting", at: now }], question, images: [], files: [], sources: [], next: [], tokens: 5 }, `${quote(state)}::jsonb, '', null`)}
${job(DONE, "smoke-chat-done", "done", { plan: plan.map((item) => ({ ...item, status: "done" })), steps: [search], question: null, images: [], files: [], sources: [], next: ["Добавь рассрочку"], tokens: 5 }, `null, 'Лучший вариант — **первый**.', now()`)}`);

step("the interface of a job is private");
const guest = await fetch(new URL(`/api/agent-task?id=${WAITS}`, base));
assert.equal(guest.status, 401);

const cookie = (await serializeSignedCookie(COOKIE, "smoke-agent-session-token-00000001", "disposable-smoke-test-secret-not-for-production")).split(";")[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU", serviceWorkers: "block" });
  await context.addCookies([{ name: COOKIE, value: cookie.slice(COOKIE.length + 1), domain: "127.0.0.1", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));

  step("a finished job becomes the reply");
  await page.goto(new URL("/?chat=smoke-chat-done&lang=ru", base).href);
  await page.getByText("Лучший вариант", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Добавь рассрочку" }).waitFor();
  assert.equal(await page.getByText("Взялся за задание", { exact: false }).count(), 0);
  await page.getByRole("button", { name: "Показать шаги" }).click();
  await page.getByText("электросамокаты Алматы").waitFor();
  step("the job of another chat is one tap away");
  await page.locator(".tk-strip").click();

  step("the form of the drawing model");
  await page.getByText("Какой моделью нарисовать?").waitFor();
  await page.getByRole("radio", { name: /Модель Два/ }).check();
  await page.getByRole("button", { name: "Нарисовать", exact: true }).click();
  // No such model is in the catalogue here, so the woken job stops honestly and can be continued.
  await page.getByText("Эта модель больше недоступна", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Продолжить", exact: true }).waitFor();
  assert.equal(sql(`select status || ' ' || error || ' ' || (state->>'imageModel') || ' ' || (state->'pending'->0->>'approved') from agent_tasks where id = '${WAITS}'`), "failed model two true");

  step("the switch and the list");
  await page.locator("[data-chat-header]").getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByText("Задания агента", { exact: true }).click();
  await page.locator(".tk-list li").nth(1).waitFor();
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".tk-list li").count(), 2, "the list stays open");
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(width[0] <= width[1], `no sideways scroll: ${width}`);
  assert.deepEqual(problems, []);
} catch (error) {
  const seen = await browser.contexts()[0]?.pages()[0]?.evaluate(() => `${location.href} | ${document.body.innerText.replace(/\s+/g, " ").slice(0, 500)}`).catch(() => "");
  throw new Error(`${String(error?.message ?? error).split("\n")[0]} | ${seen}`);
} finally {
  await browser.close();
  sql("delete from \"user\" where id = 'smoke-agent'");
}
assert.equal(sql("select count(*) from agent_tasks"), "0");
console.log("agent job checks passed");
