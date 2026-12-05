// Disposable local browser fixture. No provider, account, external write or production endpoint is used.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const url = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
url.searchParams.set("lang", "ru");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await browser.newPage({ locale: "ru-RU", viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(15000);
  const requests = [];
  await page.route("**/api/chat", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { limited: true, remaining: 3 } });
    const payload = route.request().postDataJSON();
    requests.push(payload);
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'event: delta\ndata: {"text":"Тестовый ответ браузера"}\n\nevent: done\ndata: {}\n\n',
    });
  });

  // Keep only the app-facing callback pending. The native write still succeeds,
  // which catches accidentally persisting an older empty turn after clicking Stop.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    window.aiAuditWrites = [];
    window.aiAuditWriteMode = "";
    IDBObjectStore.prototype.put = function (value, ...args) {
      if (this.name !== "chats" || !window.aiAuditWriteMode) return put.call(this, value, ...args);
      const last = value?.messages?.at(-1);
      if (last?.role !== "assistant" || last.content || last.error || last.stopped) return put.call(this, value, ...args);
      const mode = window.aiAuditWriteMode;
      window.aiAuditWriteMode = "";
      if (mode === "fail") throw new DOMException("test quota exceeded", "QuotaExceededError");
      const real = put.call(this, value, ...args);
      const fixture = { result: undefined, error: null, onsuccess: null, onerror: null };
      real.addEventListener("success", () => {
        fixture.result = real.result;
        window.aiAuditWrites.push(() => fixture.onsuccess?.());
      }, { once: true });
      real.addEventListener("error", () => {
        fixture.error = real.error;
        fixture.onerror?.();
      }, { once: true });
      return fixture;
    };
  });

  await page.goto(url.href);
  const composer = page.locator("#composer");
  const send = () => page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
  const stopped = page.getByText("Остановлено", { exact: true });
  await composer.fill("Проверка остановки до отправки");
  await page.evaluate(() => { window.aiAuditWriteMode = "wait"; });
  await send();
  await page.waitForFunction(() => window.aiAuditWrites.length === 1);
  await page.getByRole("button", { name: "Остановить", exact: true }).filter({ visible: true }).click();
  await stopped.waitFor();
  assert.equal(requests.length, 0, "no provider request was started");
  await page.evaluate(() => window.aiAuditWrites.shift()());
  // Wait for the queued, stopped snapshot itself to be written before reloading.
  await page.waitForFunction(async () => new Promise((resolve) => {
    const db = indexedDB.open("yaronetic-ai");
    db.onerror = () => resolve(false);
    db.onsuccess = () => {
      const handle = db.result;
      if (!handle.objectStoreNames.contains("chats")) { handle.close(); resolve(false); return; }
      const request = handle.transaction("chats").objectStore("chats").getAll();
      request.onsuccess = () => {
        handle.close();
        resolve(request.result.some((chat) => chat.messages.at(-1)?.stopped === true));
      };
      request.onerror = () => { handle.close(); resolve(false); };
    };
  }));
  await page.reload();
  await stopped.waitFor();

  await composer.fill("Проверка ошибки сохранения");
  await page.evaluate(() => { window.aiAuditWriteMode = "fail"; });
  await send();
  await page.getByText("Не удалось сохранить сообщение перед отправкой", { exact: true }).first().waitFor();
  assert.equal(requests.length, 0, "storage rejection never starts the provider");

  // This is a distinct user action, not a double-click within the 350ms send guard.
  const retryAfter = Date.now() + 400;
  const attachments = [
    { name: "audit-notes.txt", mimeType: "text/plain", buffer: Buffer.from("Independent attachment context ABC") },
    { name: "audit-image.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6GQAAAAASUVORK5CYII=", "base64") },
  ];
  await page.locator("#chat-file").setInputFiles(attachments);
  await page.getByText("audit-image.png", { exact: true }).first().waitFor();
  await composer.fill("Первое сообщение с файлами");
  await page.waitForFunction((threshold) => Date.now() >= threshold, retryAfter);
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/chat") && response.request().method() === "POST"),
    send(),
  ]);
  await page.getByText("Тестовый ответ браузера", { exact: true }).waitFor();
  const userMessage = page.locator(".msg-row").filter({ hasText: "Первое сообщение с файлами" });
  await userMessage.getByRole("button", { name: "Изменить", exact: true }).click();
  await page.locator(".msg-row textarea").fill("Уточнённое сообщение с файлами");
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/chat") && response.request().method() === "POST"),
    page.getByRole("button", { name: "Отправить снова", exact: true }).click(),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes("Уточнённое сообщение с файлами"));
  assert.equal(requests.length, 2);
  const original = requests[0].messages.at(-1).content;
  const edited = requests[1].messages.at(-1).content;
  assert.ok(Array.isArray(original) && Array.isArray(edited));
  assert.match(edited[0].text, /Уточнённое сообщение с файлами/);
  assert.match(edited[0].text, /Independent attachment context ABC/);
  assert.deepEqual(edited[1], original[1], "the edited turn sends the identical image data");
  console.log("AI turns: early Stop durable across reload, failed persistence does not send, edits retain text and image context.");
} finally {
  await browser.close();
}
