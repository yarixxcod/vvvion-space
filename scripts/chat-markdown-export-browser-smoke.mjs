// Disposable browser, local seeded transcripts only. All outbound origins and
// model requests are blocked, and no account or provider is used.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const url = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
url.searchParams.set("lang", "ru");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
  await context.route("**/*", async route => {
    const target = new URL(route.request().url());
    if (target.origin !== url.origin) return route.abort();
    if (target.pathname === "/__markdown-export-fixture") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Local export fixture</title>" });
    if (target.pathname === "/api/chat") {
      if (route.request().method() !== "GET") return route.abort();
      return route.fulfill({ json: { limited: true, remaining: 3 } });
    }
    return route.continue();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(new URL("/__markdown-export-fixture", url).href);
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("yaronetic-ai", 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("chats", { keyPath: "id" }).createIndex("updatedAt", "updatedAt");
        db.createObjectStore("providers", { keyPath: "id" });
        db.createObjectStore("books", { keyPath: "id" }).createIndex("ownerId", "ownerId");
        db.createObjectStore("bookFiles", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("chats", "readwrite");
        const turn = (id, role, content, extra) => ({ id, role, content, createdAt: Date.now(), ...extra });
        const store = tx.objectStore("chats");
        store.put({ id: "export-fixture", title: "Формула Қ", createdAt: Date.now(), updatedAt: Date.now(), messages: [
          turn("first", "user", "Проверка экспорта $Z/A$"),
          turn("reply", "assistant", "Проверка ответа\n\n```vvvion-card\n<div><p>Образец</p></div>\n```", { reasoning: "must not export thought" }),
        ] });
        store.put({ id: "another-fixture", title: "Другая история", createdAt: Date.now(), updatedAt: Date.now(), messages: [turn("other", "user", "must not export another chat")] });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
    localStorage.setItem("yaronetic.chatOwner", "guest");
    localStorage.setItem("yaronetic.activeChatId", "export-fixture");
  });

  await page.goto(url.href);
  await page.getByText("Проверка ответа", { exact: true }).waitFor();
  await page.locator("[data-chat-header]").getByRole("button", { name: "Ещё", exact: true }).click();
  const download = page.getByRole("button", { name: "Скачать Markdown", exact: true });
  await download.waitFor();
  assert.equal(await download.isEnabled(), true, "the current owned transcript is exportable");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  assert.equal(file.suggestedFilename(), "формула-қ.md");
  const source = await readFile(await file.path(), "utf8");
  assert.match(source, /Проверка экспорта \$Z\/A\$/);
  assert.match(source, /Проверка ответа/);
  assert.match(source, /```html\n[^\n]*Образец/);
  assert.doesNotMatch(source, /must not export/);
  console.log("Mobile AI chat menu downloads the active transcript only, with exact math, inert visual source and no reasoning.");
} finally {
  await browser.close();
}
