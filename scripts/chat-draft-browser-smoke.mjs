// Loopback only: use a fresh local DB and no model-provider requests.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, locale: "ru-RU", serviceWorkers: "block"});
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname !== "/api/chat") return route.continue();
    return request.method() === "POST"
      ? route.fulfill({contentType: "text/event-stream", body: 'event: delta\ndata: {"text":"Готово, тестовый ответ."}\n\nevent: done\ndata: {}\n\n'})
      : route.fulfill({json: {ok: true, limited: true, remaining: 3}});
  });
  const page = await context.newPage();
  const root = new URL("/?lang=ru", base).href;
  await page.goto(root, {waitUntil: "domcontentloaded"});
  const composer = page.locator("textarea#composer");
  const awaitText = (text) => page.waitForFunction((expected) => {
    const input = document.querySelector("textarea#composer");
    return input && !input.disabled && input.value === expected;
  }, text, {timeout: 45_000});

  const submit = async (text) => {
    await composer.fill(text);
    await page.getByRole("button", {name: "Отправить", exact: true}).filter({visible: true}).click();
    await page.getByText("Готово, тестовый ответ.", {exact: true}).last().waitFor();
    await awaitText("");
    const leftovers = await page.evaluate((expected) => Object.keys(localStorage)
      .some(key => key.startsWith("vv-draft-v2:") && localStorage.getItem(key) === expected), text);
    assert.equal(leftovers, false);
  };
  await submit("Создаём существующий чат");

  const chatDraft = "Был в существующем чате\nи остался здесь.";
  await composer.fill(chatDraft);
  await page.reload({waitUntil: "domcontentloaded"});
  await awaitText(chatDraft);
  await page.getByText("Готово, тестовый ответ.", {exact: true}).last().waitFor();
  await composer.fill("");

  await page.goto(new URL("/?new=1&lang=ru", base).href, {waitUntil: "domcontentloaded"});
  await page.waitForURL(url => !url.searchParams.has("new"));
  const newDraft = "Черновик нового чата\nпосле перезагрузки";
  await composer.fill(newDraft);
  await page.reload({waitUntil: "domcontentloaded"});
  await awaitText(newDraft);
  assert.equal(await page.getByText("Готово, тестовый ответ.", {exact: true}).count(), 0);

  await page.getByRole("button", {name: "Круг", exact: true}).filter({visible: true}).first().click();
  await page.waitForURL(url => url.searchParams.has("place"));
  await page.goBack({waitUntil: "domcontentloaded"});
  await awaitText(newDraft);

  console.log("Draft: existing chat, new chat with history, reload, Circle back, successful send clears (390 px).");
} finally {
  await browser.close();
}
