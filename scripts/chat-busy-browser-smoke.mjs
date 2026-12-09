// User-facing regression with disposable SSE fixtures. No real provider calls.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const root = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "::1", "[::1]"].includes(root.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  for (const width of [390, 1350]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    const requests = [];
    try {
      await page.route("**/*", async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== root.origin) return route.abort();
        if (url.pathname !== "/api/chat") return route.continue();
        if (request.method() !== "POST" || request.postDataJSON()?.mode === "stop") {
          return route.fulfill({ json: { ok: true, limited: true, remaining: 3 } });
        }
        requests.push(request.postDataJSON());
        const body = requests.length === 1
          ? 'event: reason\ndata: {"text":"Hidden reasoning only"}\n\nevent: done\ndata: {}\n\n'
          : requests.length === 3
            ? 'event: error\ndata: {"message":"Fixture timeout","kind":"timeout"}\n\n'
            : 'event: delta\ndata: {"text":"Local recovery reply."}\n\nevent: done\ndata: {}\n\n';
        // Model responses here are instantaneous. Make the simulated timeout
        // outlast the real composer's double-submit guard before the next send.
        if (requests.length === 3) await new Promise(resolve => setTimeout(resolve, 425));
        return route.fulfill({ contentType: "text/event-stream", body });
      });
      const url = new URL(root);
      url.searchParams.set("lang", "ru");
      await page.goto(url.href);
      const prompt = "Проверка пустого ответа";
      await page.locator("#composer").fill(prompt);
      await page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
      const card = page.locator("aside").filter({ hasText: "Модель сейчас сильно загружена" });
      await card.waitFor();
      assert.equal(await card.getByRole("status").count(), 1);
      assert.equal(await page.locator("[data-chat-transcript]").getByText(prompt, { exact: true }).count(), 1);
      assert.equal(await card.evaluate(el => el.scrollWidth > el.clientWidth), false);
      const model = card.getByRole("button", { name: "Другая модель" });
      await model.click();
      const other = page.locator('#chat-busy-model-options button[role=option][aria-selected=false]:not([aria-label*="нужна подписка"])').first();
      await other.click();
      await card.getByRole("button", { name: "Повторить", exact: true }).click();
      await page.getByText("Local recovery reply.", { exact: true }).waitFor();
      await card.waitFor({ state: "hidden" });
      assert.equal(await page.locator("[data-chat-transcript]").getByText(prompt, { exact: true }).count(), 1);
      assert.equal(requests.length, 2);
      assert.notEqual(requests[0].model, requests[1].model);

      const send = async text => {
        await page.locator("#composer").fill(text);
        await page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
      };
      await send("Проверка тайм-аута");
      await card.waitFor();
      await send("Продолжаю диалог");
      await card.waitFor({ state: "hidden" });
      await page.getByText("Local recovery reply.", { exact: true }).nth(1).waitFor();
      assert.equal(requests.length, 4);
    } finally {
      await page.close();
    }
  }
  console.log("Empty chat stream: accessible busy card and another-model retry at 390px and 1350px.");
} finally {
  await browser.close();
}
