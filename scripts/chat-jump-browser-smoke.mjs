// Loopback only; seed a long response without calling any model provider.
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
  const colors = [];
  for (const [colorScheme, reducedMotion] of [["dark", "reduce"], ["light", "no-preference"]]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, reducedMotion, serviceWorkers: "block" });
    await ctx.addInitScript(theme => localStorage.setItem("yaronetic.theme", theme), colorScheme);
    await ctx.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== base.origin) return route.abort();
      if (url.pathname !== "/api/chat") return route.continue();
      if (req.method() !== "POST") return route.fulfill({ json: { ok: true, limited: true, remaining: 3 } });
      const answer = Array.from({ length: 70 }, (_, i) => `Абзац ${i + 1}. Проверка прокрутки.`).join("\n\n");
      return route.fulfill({ contentType: "text/event-stream", body: `event: delta\ndata: ${JSON.stringify({ text: answer })}\n\nevent: done\ndata: {}\n\n` });
    });
    const page = await ctx.newPage();
    await page.goto(new URL("/?app=1&lang=ru", base).href);
    await page.locator("#composer").fill("Проверка указателя");
    await page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
    await page.getByText("Абзац 70. Проверка прокрутки.", { exact: true }).waitFor();
    const transcript = page.locator("[data-chat-transcript]");
    const jump = page.getByRole("button", { name: "К последнему", exact: true });
    await transcript.focus();
    await page.keyboard.press("Home");
    await jump.waitFor({ state: "visible" });
    const look = await jump.evaluate((button) => {
      const css = getComputedStyle(button);
      const box = button.getBoundingClientRect();
      return { color: css.color, width: button.offsetWidth, height: button.offsetHeight, right: button.parentElement.getBoundingClientRect().right - box.right, page: [innerWidth, box.left, box.right, css.right, css.animationName] };
    });
    assert.ok(look.height >= 44 && look.width >= 44 && look.width <= 52, "round touch target that hides little text");
    assert.ok(look.right <= 24, `stays at the edge: ${JSON.stringify(look)}`);
    colors.push(look.color);
    await jump.focus();
    await page.keyboard.press("Enter");
    await jump.waitFor({ state: "hidden" });
    assert.equal(await transcript.evaluate(node => node === document.activeElement), true);
    await page.waitForFunction(() => {
      const node = document.querySelector("[data-chat-transcript]");
      return node && node.scrollHeight - node.clientHeight - node.scrollTop <= 4;
    }, undefined, { timeout: 8000 }).catch(async () => {
      const read = () => transcript.evaluate((node) => `top ${node.scrollTop} of ${node.scrollHeight - node.clientHeight}`);
      const first = await read();
      await page.waitForTimeout(1500);
      throw new Error(`Did not reach the end (${reducedMotion}): ${first}, then ${await read()}, button ${await jump.count()}`);
    });
    await ctx.close();
  }
  assert.notEqual(colors[0], colors[1]);
  console.log("Jump to latest: round edge button in light/dark, 44px target, keyboard focus, reduced/smooth scroll passed.");
} finally {
  await browser.close();
}
