// Run against a local VVVion dev or production-preview server:
// node scripts/composer-tour-smoke.mjs http://127.0.0.1:8080/
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const url = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
url.searchParams.set("lang", "en");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  for (const width of [320, 360, 390, 1440]) {
    const mobile = width < 1024;
    const page = await browser.newPage({ viewport: { width, height: 840 }, hasTouch: mobile, locale: "en-US", reducedMotion: "reduce" });
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    const textarea = page.locator("#composer");
    await page.waitForFunction(() => {
      const field = document.getElementById("composer");
      return field?.style.height;
    });
    await textarea.fill("Long draft: how can I compare different interface styles for our next team project?");
    const composer = page.locator('[data-tour="composer"]');
    if (mobile) {
      const field = await textarea.boundingBox();
      const surface = await composer.boundingBox();
      assert.ok(field && surface && field.width >= surface.width - 20, `${width}: text input doesn't span its form`);
      const actions = [
        composer.locator('[data-tour="composer-add"]'),
        composer.getByRole("button", { name: "Stickers", exact: true }),
        composer.getByRole("button", { name: "Send", exact: true }),
      ];
      for (const action of actions) {
        const box = await action.boundingBox();
        assert.ok(box && box.y >= field.y + field.height - 1, `${width}: a control crowds the text row`);
        assert.ok(box.width >= 44 && box.height >= 44, `${width}: tiny mobile action`);
      }
      await actions[0].click();
      await page.locator("[data-composer-sheet]").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("[data-composer-sheet]").waitFor({ state: "hidden" });
    } else {
      const signal = composer.locator(".signal");
      await signal.waitFor();
      assert.match(await signal.getAttribute("title"), /model/i, "English signal tooltip");
      const model = page.locator("button#model");
      const label = model.locator("span.truncate");
      const dimensions = await label.evaluate((element) => ({
        fitted: element.scrollWidth <= element.clientWidth + 1,
        width: element.clientWidth,
      }));
      assert.ok(dimensions.fitted, `1440: model label still ellipsized at ${dimensions.width}px`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await textarea.fill("");
    const launch = page.getByRole("button", { name: "Take the tour", exact: true });
    await launch.click();
    const tour = page.getByRole("dialog", { name: "The message", exact: true });
    const guide = tour.getByText(mobile ? "Open + for web search" : "are below the field", { exact: false });
    await guide.waitFor();
    const guideCard = await tour.locator("div").filter({ hasText: mobile ? "Open + for web search" : "are below the field" }).first().boundingBox();
    const anchor = await (mobile ? composer.locator('[data-tour="composer-add"]') : composer).boundingBox();
    assert.ok(guideCard && guideCard.x >= 0 && guideCard.x + guideCard.width <= width + 1);
    assert.ok(anchor && (guideCard.y + guideCard.height <= anchor.y || guideCard.y >= anchor.y + anchor.height),
      `${width}: tour card obscures its target`);
    await page.keyboard.press("Shift+Tab");
    const next = tour.getByRole("button", { name: "Next", exact: true });
    assert.ok(await next.evaluate((el) => document.activeElement === el), "tour traps keyboard focus");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "History", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await tour.waitFor({ state: "hidden" });
    await page.close();
    console.log(`PASS composer and tour at ${width}px`);
  }
} finally {
  await browser.close();
}
