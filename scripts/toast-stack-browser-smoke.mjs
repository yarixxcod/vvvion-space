// Dev-server fixture. All requests stay on loopback; no production account or secrets.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const root = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["localhost", "127.0.0.1", "::1", "[::1]"].includes(root.hostname));
for (const [width, theme] of [
  [320, "dark"],
  [390, "light"],
  [1280, "light"],
]) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      ...(process.env.CHROMIUM_SINGLE_PROCESS === "1"
        ? ["--no-zygote", "--single-process", "--disable-gpu"]
        : []),
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      serviceWorkers: "block",
      hasTouch: width < 500,
      isMobile: width < 500,
      reducedMotion: "reduce",
    });
    try {
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === root.origin ? route.continue() : route.abort(),
      );
      await page.addInitScript((value) => localStorage.setItem("yaronetic.theme", value), theme);
      const url = new URL(root);
      url.searchParams.set("lang", "ru");
      await page.goto(url.href);
      const stack = page.getByRole("region", { name: "Уведомления" });
      await stack.waitFor();
      await page.evaluate(async () => {
        const response = await fetch("/src/components/yaronetic/toast-stack.tsx");
        const match = (await response.text()).match(/from ["']([^"']*sonner[^"']*)["']/);
        if (!match) throw new Error("Run this smoke against the Vite dev server");
        const { toast } = await import(match[1]);
        toast.dismiss();
        toast.success("First", { id: "fixture-1", duration: 1500 });
        toast.error("Second with a longer title to exercise wrapping in narrow screens", {
          id: "fixture-2",
          duration: Infinity,
        });
        toast("Third", {
          id: "fixture-3",
          duration: Infinity,
          action: {
            label: "Undo fixture",
            onClick: () => {
              document.body.dataset.fixtureUndo = "ok";
            },
          },
        });
        toast.warning("Fourth", { id: "fixture-4", duration: 1250 });
        toast.message("Fifth", { id: "fixture-5", duration: Infinity });
      });
      const titles = () => stack.locator(".vv-notice-title").allTextContents();
      const popup = (label) => stack.locator(".vv-notice").filter({ hasText: label });
      await popup("Second").waitFor();
      const long = "Second with a longer title to exercise wrapping in narrow screens";
      // Phones show two notices, wide screens three; the rest wait their turn.
      assert.deepEqual(await titles(), width < 500 ? ["First", long] : ["First", long, "Third"]);
      await popup("Third").waitFor();
      if (width < 500) {
        const undo = stack.getByRole("button", { name: "Undo fixture" });
        const row = await popup("Third").boundingBox();
        const title = await popup("Third").locator(".vv-notice-title").boundingBox();
        const action = await undo.boundingBox();
        const header = await page.locator("[data-chat-header]").boundingBox();
        const composer = await page.locator(".composer-dock").boundingBox();
        assert.ok(row && title && action && row.height <= 62);
        assert.ok(header && composer && row.y >= header.y + header.height + 8);
        assert.ok(row.y + row.height < composer.y, "notice stays above the composer");
        assert.ok(action.x > title.x && action.height >= 44, "one-row action remains touch sized");
        const close = await popup("Third")
          .getByRole("button", { name: "Закрыть уведомление" })
          .boundingBox();
        assert.ok(close && close.width >= 44 && close.height >= 44);
      }
      assert.ok(
        await stack.locator("li").evaluateAll((rows) =>
          rows.every((row, i) => {
            const r = row.getBoundingClientRect();
            return (
              r.left >= 0 &&
              r.right <= innerWidth &&
              (!i || rows[i - 1].getBoundingClientRect().bottom + 7 <= r.top)
            );
          }),
        ),
      );
      if (width >= 500) await popup("Fourth").waitFor();
      assert.equal(await popup("First").count(), 0);
      await popup("Second").getByRole("button", { name: "Закрыть уведомление" }).click();
      await popup(width < 500 ? "Fourth" : "Fifth").waitFor();
      assert.deepEqual(await titles(), width < 500 ? ["Third", "Fourth"] : ["Third", "Fourth", "Fifth"]);
      await stack.getByRole("button", { name: "Undo fixture" }).click();
      await popup("Third").waitFor({ state: "detached" });
      assert.equal(await page.locator("body").getAttribute("data-fixture-undo"), "ok");
      await popup("Fourth").waitFor({ state: "detached" });
      assert.equal(await popup("Fifth").count(), 1);
      await page.evaluate(() => window.dispatchEvent(new Event("vvvion:network-notice")));
      await popup("Не удалось связаться с сервером.").waitFor();
      assert.equal(await popup("Не удалось связаться с сервером.").count(), 1);
      if (width < 500) {
        await page.locator("#composer").focus();
        // Simulate a keyboard covering the lower part of the visual viewport.
        await page.evaluate(() => {
          const visual = window.visualViewport;
          Object.defineProperty(visual, "height", { configurable: true, value: 330 });
          visual.dispatchEvent(new Event("resize"));
        });
        await page.waitForFunction(() => document.querySelectorAll(".vv-notice").length === 1);
        const rail = await stack.locator(".vv-notice").boundingBox();
        const header = await page.locator("[data-chat-header]").boundingBox();
        assert.ok(rail && header && rail.y >= header.y + header.height + 8);
        assert.ok(rail.y + rail.height < 330, "notice does not enter the keyboard area");
        assert.equal(await page.locator("#composer").evaluate((node) => node === document.activeElement), true);
      }
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
console.log(
  "Toast stack: dark/light, 320px, 390px and desktop, no overlap with header/composer/keyboard, FIFO, timed & manual dismissal, action buttons and network copy.",
);
