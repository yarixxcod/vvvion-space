// Run against a loopback app with a browser-only fixture for /api/chat.
// Never sends a chat request to the app server or any remote provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const markdown = [
  "Сравним $Z/A$ в обычном тексте.",
  String.raw`При $T_{\text{цив}} = 10^4$ лет это примерно $10^{-9}$.`,
  "",
  String.raw`\[\left(\frac{Z}{A}\right)_\text{бетон} \approx 0{,}50\qquad \left(\frac{Z}{A}\right)_\text{CH}_2=0{,}571\]`,
  "",
  "| Материал | $Z/A$ |",
  "|-----|-----|",
  "| Бетон | 0,50 |",
  "",
  "```vvvion-card",
  '<section class="summary"><h3>Карточка примера</h3><table><caption>Сравнение</caption><thead><tr><th>Материал</th><th>Значение</th></tr></thead><tbody><tr><td>Бетон</td><td>0,50</td></tr></tbody></table></section>',
  "```",
  "",
  "```html",
  "<p>Исходный пример</p>",
  "```",
].join("\n");
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: "block", reducedMotion: "reduce" });
  let chatRequests = 0;
  await ctx.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname !== "/api/chat") return route.continue();
    if (req.method() !== "POST") return route.fulfill({ json: { ok: true, limited: true, remaining: 3 } });
    chatRequests += 1;
    return route.fulfill({ contentType: "text/event-stream", body:
      `event: delta\ndata: ${JSON.stringify({ text: markdown })}\n\nevent: reaction\ndata: {"reaction":"sparkles"}\n\nevent: done\ndata: {}\n\n` });
  });
  const page = await ctx.newPage();
  await page.goto(new URL("/?lang=ru", base).href);
  await page.locator("#composer").fill("Какая разница между плотностью и торможением?");
  await page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
  await page.getByRole("heading", { name: "Карточка примера", exact: true }).waitFor();
  await page.locator(".vv-inline-card caption").getByText("Сравнение", { exact: true }).waitFor();
  await page.getByText("<p>Исходный пример</p>", { exact: true }).waitFor();
  await page.locator(".katex").nth(2).waitFor({ state: "attached" });
  assert.ok(await page.locator(".katex").count() >= 3, "inline, display, and table formula are rendered");
  assert.equal(await page.locator(".katex-error").count(), 0);
  const inlineSuperscript = page.locator(".math-inline").filter({ has: page.locator('annotation').filter({ hasText: /цив/ }) });
  await inlineSuperscript.waitFor();
  assert.equal(await inlineSuperscript.evaluate(node => getComputedStyle(node).scrollbarWidth), "none");
  // A real, overlong formula must still be horizontally scrollable, even without the painted thumb.
  assert.equal(await inlineSuperscript.evaluate(node => {
    node.style.maxWidth = "24px";
    node.scrollLeft = node.scrollWidth;
    const canScroll = node.scrollLeft > 0;
    node.style.removeProperty("max-width");
    return canScroll;
  }), true);

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  assert.equal(chatRequests, 1);
  await page.locator(".msg-row").filter({ hasText: "Какая разница между плотностью и торможением?" }).getByText("✨", { exact: true }).waitFor();

  const header = page.locator(".app-root header");
  await header.getByRole("button", { name: "Ещё", exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать Markdown", exact: true }).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /\.md$/u);
  const body = await readFile(await download.path(), "utf8");
  assert.match(body, /плотностью и торможением/u);
  assert.match(body, /\$Z\/A\$/u);
  assert.match(body, /Сравнение/u);
  assert.match(body, /\| Материал \| Значение \|/u);
  assert.match(body, /<p>Исходный пример<\/p>/u);
  assert.doesNotMatch(body, /\[\[reaction:/u);
  console.log("390px chat: inline/display/table math, inline HTML card, normal code block, and actual Markdown download passed.");
} finally {
  await browser.close();
}
