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
  for (const [width, height] of [[320, 740], [360, 840], [390, 844], [740, 390], [1440, 840]]) {
    const mobile = width < 1024;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, locale: "en-US", reducedMotion: "reduce" });
    await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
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
      const desktopTrigger = composer.locator(".dc-model-trigger");
      await desktopTrigger.click();
      const model = page.locator("#model-desktop");
      await model.waitFor();
      assert.match(await desktopTrigger.getAttribute("aria-label"), /settings/i);
      const label = desktopTrigger.locator(".dc-model-name");
      const dimensions = await label.evaluate((element) => ({
        fitted: element.scrollWidth <= element.clientWidth + 1,
        width: element.clientWidth,
      }));
      assert.ok(dimensions.fitted, `1440: model label still ellipsized at ${dimensions.width}px`);
      await page.keyboard.press("Escape");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await textarea.fill("");
    const launch = page.getByRole("button", { name: "Take the tour", exact: true });
    await launch.click();
    const tour = page.getByRole("dialog", { name: "The message", exact: true });
    const guide = tour.getByText(mobile ? "Open + for web search" : "are below the field", { exact: false });
    await guide.waitFor();
    await tour.locator("[data-tour-spot]").waitFor();
    const guideCard = await tour.locator("[data-tour-card]").boundingBox();
    const anchor = await (mobile ? composer.locator('[data-tour="composer-add"]') : composer).boundingBox();
    assert.ok(guideCard && guideCard.x >= 0 && guideCard.x + guideCard.width <= width + 1);
    assert.ok(anchor && (guideCard.y + guideCard.height <= anchor.y || guideCard.y >= anchor.y + anchor.height),
      `${width}: tour card obscures its target`);
    await page.keyboard.press("Shift+Tab");
    const next = tour.getByRole("button", { name: "Next", exact: true });
    assert.ok(await next.evaluate((el) => document.activeElement === el), "tour traps keyboard focus");
    await page.keyboard.press("Enter");
    const settings = page.getByRole("dialog", { name: "Response settings", exact: true });
    await settings.waitFor();
    assert.equal(await settings.getByRole("progressbar").getAttribute("aria-valuenow"), "2");
    await page.keyboard.press("ArrowRight");
    await page.getByRole("dialog", { name: "History", exact: true }).waitFor();
    await page.keyboard.press("ArrowLeft");
    await settings.waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-tour-card]").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-tour-launch"));
    if (width === 390 || width === 1440) {
      await launch.click();
      for (const title of ["The message", "Response settings", "History", "Circle", "Messages", "Feed", "Leisure", "Services", "More sections", "Disk", "Bank", "Shop", "Apps"]) {
        const overlay = page.locator("[data-tour-card]");
        await overlay.getByRole("heading", { name: title, exact: true }).waitFor();
        const card = await overlay.boundingBox();
        assert.ok(card && card.y >= 0 && card.y + card.height <= height + 1, `${width}: ${title} is outside the viewport`);
        await overlay.getByRole("button", { name: title === "Apps" ? "Done" : "Next", exact: true }).click();
      }
      await page.locator("[data-tour-card]").waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.activeElement?.hasAttribute("data-tour-launch"));
      assert.equal(new URL(page.url()).searchParams.has("place"), false);
    }
    assert.equal(await page.getByRole("button", { name: "Learn in chat", exact: true }).count(), 0);
    await page.close();
    console.log(`PASS composer and tour at ${width}px`);
  }
} finally {
  await browser.close();
}
