// node scripts/workspace-browser-smoke.mjs http://127.0.0.1:18080
// Guest pass over the chat, Studio and Artifacts: layout, navigation, artifact panel and voice message.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:8080";
const page1 = "<!doctype html><html><head><title>Кофейня</title></head><body><h1>Кофе</h1><script>document.body.dataset.ok='1'</script>" + "<p>Меню</p>".repeat(20) + "</body></html>";
const page2 = page1.replace("Меню", "Новое меню");
const browser = await chromium.launch();
let failed = false;

async function run(name, action) {
  try {
    await action();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed = true;
    console.log(`::error title=${name}::${String(error?.message ?? error).replace(/\r?\n/g, " | ").slice(0, 900)}`);
  }
}

for (const width of [320, 390, 768, 1440]) {
  await run(`workspaces at ${width}px`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: "ru-RU" });
    await context.route("**/api/tts", (route) => route.request().method() === "GET"
      ? route.fulfill({ json: { ready: true } })
      : route.fulfill({ contentType: "audio/wav", body: wav(1) }));
    const page = await context.newPage();
    const errors = [];
    // The root document already reports a recoverable hydration warning about <html>; see ai-bench-browser-smoke.
    page.on("pageerror", (error) => { if (!/React error #418.*HTML/.test(error.message)) errors.push(`${page.url()} ${error.message}`); });
    const fits = async (where, menu = true) => {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wide <= 0, `${where}: horizontal overflow ${wide}px`);
      if (!menu) return;
      for (const tab of await page.locator(".mm-item:visible:not([inert] *)").all()) {
        const box = await tab.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= 845, `${where}: navigation is off screen`);
      }
      assert.equal(await page.locator('.mm-item[aria-current="page"]:visible:not([inert] *)').count(), 1, `${where}: one active tab`);
    };
    await page.goto(`${base}/?app=1`, { waitUntil: "networkidle" });
    await page.locator("#composer:not([disabled])").waitFor({ timeout: 20_000 });
    await fits("chat");
    const wideLayout = width >= 1024;
    const call = page.locator(wideLayout ? ".dc-toolbar" : "[data-composer-actions]").getByRole("button", { name: "Звонок", exact: true });
    await call.waitFor();
    await page.locator("#composer").fill("Привет");
    await call.waitFor({ state: "detached" });
    await page.locator("#composer").fill("");
    assert.equal(await page.getByRole("button", { name: /Диктовать текст/ }).filter({ visible: true }).count(), 1, "one dictation button");

    // A finished guest conversation, stored exactly as the app stores it.
    await page.evaluate(async ([a, b]) => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("yaronetic-ai");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const now = Date.now();
      const say = (id, role, content, at) => ({ id, role, content, createdAt: now + at });
      const tx = db.transaction("chats", "readwrite");
      tx.objectStore("chats").put({ id: "smoke-chat-0001", title: "Кофейня", createdAt: now, updatedAt: now + 9, messages: [
        say("m1", "user", "Сделай сайт", 1), say("m2", "assistant", "Готово.\n\n```html\n" + a + "\n```", 2),
        say("m3", "user", "Обнови меню", 3), say("m4", "assistant", "Обновил меню.\n\n```html\n" + b + "\n```", 4),
      ] });
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      db.close();
      localStorage.setItem("yaronetic.chatOwner", "guest");
    }, [page1, page2]);
    await page.goto(`${base}/?chat=smoke-chat-0001`, { waitUntil: "networkidle" });
    await page.locator(".ac-card").nth(1).waitFor({ timeout: 20_000 });
    assert.equal(await page.locator(".ac-card").count(), 2, "both versions are cards");
    await page.locator(".ac-card").nth(1).click();
    await page.locator(".ap").waitFor();
    assert.match(await page.locator(".ap-versions").innerText(), /2\/2/);
    await page.frameLocator(".ap-body iframe").locator('body[data-ok="1"]').waitFor();
    await fits("artifact panel");
    await page.getByRole("button", { name: "Предыдущая версия" }).click();
    assert.match(await page.locator(".ap-versions").innerText(), /1\/2/);
    await page.locator(".ap").getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.locator(".ap").waitFor({ state: "detached" });

    await page.goto(`${base}/projects`, { waitUntil: "networkidle" });
    await page.locator(".ag-item").waitFor();
    assert.equal(await page.locator(".ag-item").count(), 1, "versions are grouped");
    assert.equal(await page.locator(".ag-filter").count(), 0, "one kind needs no filter");
    await page.locator(".ag-search input").fill("нет такого");
    await page.getByRole("button", { name: "Показать все" }).click();
    await page.locator(".ag-item").waitFor();
    for (const box of await Promise.all((await page.locator(".ag-tools button:visible, .ag-search").all()).map((item) => item.boundingBox())))
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, "gallery tools fit");
    await fits("artifacts");
    await page.locator(".ag-item > button").first().click();
    await page.locator(".ap-revise input").fill("Добавь адрес");
    await page.locator(".ap-revise button").click();
    await page.waitForFunction(() => document.querySelector("#composer")?.value.includes("Добавь адрес"), undefined, { timeout: 20_000 });

    await page.goto(`${base}/studio`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Войти" }).waitFor({ timeout: 20_000 });
    await fits("studio");
    await page.getByRole("link", { name: "Назад в Сервисы", exact: true }).click();
    await page.waitForURL(/place=services/);
    // A guest is asked to sign in here: on a phone that takes the whole screen, beside the rail on a wide one.
    await page.locator("[data-circle]").getByRole("heading", { name: "Регистрация" }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(700);
    await fits("services", width >= 768);
    await page.goto(`${base}/projects`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Forge", exact: true }).click();
    await page.getByRole("heading", { name: "VVVion Forge" }).waitFor({ timeout: 20_000 });
    await fits("forge");
    assert.deepEqual(errors, []);
    await context.close();
  });
}
await browser.close();
if (failed) process.exit(1);

function wav(seconds) {
  const rate = 8_000, size = rate * seconds, buffer = Buffer.alloc(44 + size, 128);
  buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + size, 4); buffer.write("WAVEfmt ", 8); buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22); buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32); buffer.writeUInt16LE(8, 34); buffer.write("data", 36); buffer.writeUInt32LE(size, 40);
  return buffer;
}
