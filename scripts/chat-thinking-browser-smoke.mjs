// Loopback UI fixture: no provider traffic or real user data.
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
  for (const fixture of [
    { lang: "ru", colorScheme: "dark", reducedMotion: "no-preference", label: "В раздумье", send: "Отправить", done: true },
    { lang: "en", colorScheme: "light", reducedMotion: "reduce", label: "Thinking", send: "Send", done: false, stop: "Stop" },
    { lang: "kk", colorScheme: "dark", reducedMotion: "reduce", label: "Ойланып жатыр", send: "Жіберу", done: true },
  ]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: fixture.colorScheme,
      reducedMotion: fixture.reducedMotion, serviceWorkers: "block", isMobile: true, hasTouch: true });
    let release;
    const held = new Promise(resolve => { release = resolve; });
    try {
      await page.addInitScript(theme => localStorage.setItem("yaronetic.theme", theme), fixture.colorScheme);
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== root.origin) return route.abort();
        if (url.pathname !== "/api/chat") return route.continue();
        if (route.request().method() !== "POST" || route.request().postDataJSON().mode === "stop") {
          return route.fulfill({ json: { ok: true, limited: true, remaining: 3 } });
        }
        await held;
        if (!fixture.done) return route.abort().catch(() => undefined);
        return route.fulfill({ contentType: "text/event-stream",
          body: 'event: delta\ndata: {"text":"Local browser fixture reply."}\n\nevent: done\ndata: {}\n\n' });
      });
      const url = new URL(root);
      url.searchParams.set("lang", fixture.lang);
      await page.goto(url.href);
      const composer = page.locator("#composer");
      await composer.fill("Hello, fixture");
      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === "/api/chat" && request.method() === "POST", { timeout: 18_000 }),
        page.getByRole("button", { name: fixture.send, exact: true }).filter({ visible: true }).click(),
      ]);
      const status = page.locator(".vv-chat-thinking");
      await status.waitFor({ timeout: 12_000 });
      assert.equal(await status.getAttribute("role"), "status");
      const visibleLabel = status.locator('[data-thinking-copy]');
      assert.equal(await visibleLabel.innerText(), fixture.label);
      assert.equal(await status.locator("path").count(), 2);
      assert.equal(await status.evaluate(node => parseFloat(getComputedStyle(node).fontSize)), 16);
      assert.equal(await status.locator("path").first().evaluate(node => getComputedStyle(node).animationName),
        fixture.reducedMotion === "reduce" ? "none" : "vv-chat-star-twinkle");
      assert.equal(await page.locator("html").evaluate(node => node.classList.contains("light")), fixture.colorScheme === "light");
      if (fixture.reducedMotion === "no-preference") {
        const seen = [fixture.label];
        for (let i = 0; i < 3; i += 1) {
          await page.waitForFunction(previous => document.querySelector("[data-thinking-copy]")?.textContent !== previous, seen.at(-1));
          seen.push(await visibleLabel.innerText());
        }
        assert.equal(new Set(seen).size, 4, "thinking copy does not repeat within a cycle");
        assert.equal(await status.locator(".sr-only").innerText(), fixture.label);
      } else {
        await page.waitForTimeout(3_300);
        assert.equal(await visibleLabel.innerText(), fixture.label);
      }
      if (fixture.done) {
        release();
        await page.getByText("Local browser fixture reply.", { exact: true }).waitFor();
      } else {
        await page.getByRole("button", { name: fixture.stop, exact: true }).filter({ visible: true }).click();
      }
      await status.waitFor({ state: "detached" });
    } finally {
      release();
      await page.close();
    }
  }
  console.log("Thinking status: two stars, RU/EN/KK labels, reduced motion, completion and stop at 390px.");
} finally {
  await browser.close();
}
