// Run against local VVVion with CHROMIUM_PATH=/usr/bin/chromium if needed.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
base.searchParams.set("lang", "en");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  for (const [width, theme] of [[320, "dark"], [390, "light"], [820, "dark"]]) {
    const page = await browser.newPage({ viewport: { width, height: 715 }, hasTouch: true, reducedMotion: "reduce" });
    // Never hit any provider or third-party service in this UI-only smoke.
    await page.route("**/*", route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
    await page.goto(base.href, { waitUntil: "domcontentloaded" });
    const trigger = page.locator('[data-tour="composer-add"]');
    await trigger.waitFor();
    await page.evaluate(theme => document.documentElement.classList.toggle("light", theme === "light"), theme);
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Chat settings", exact: true });
    await dialog.waitFor();
    const model = dialog.getByRole("button", { name: /^Model\b/ });
    const role = dialog.getByRole("button", { name: /^Role\b/ });
    for (const el of [model, role, dialog.getByRole("button", { name: "File", exact: true }), dialog.getByRole("button", { name: "Call", exact: true })]) {
      const box = await el.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, `${width}: touch target`);
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `${width}: controls fit viewport`);
    }
    assert.deepEqual(await dialog.getByRole("group", { name: "Response format" }).getByRole("button").allTextContents(),
      ["Text", "Image", "Script"]);
    const initiallyPressed = await dialog.getByRole("button", { name: "Text", exact: true }).getAttribute("aria-pressed");
    assert.equal(initiallyPressed, "true");
    await dialog.getByRole("button", { name: "Script", exact: true }).click();
    assert.equal(await dialog.getByRole("button", { name: "Script", exact: true }).getAttribute("aria-pressed"), "true");
    await dialog.getByRole("button", { name: "Text", exact: true }).click();
    await role.click();
    await page.getByRole("dialog", { name: "Roles and characters", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor();
    assert.ok(await role.evaluate(el => el === document.activeElement), "back restores role control focus");
    if (await model.isEnabled()) {
      await model.click();
      const picker = page.getByRole("dialog", { name: "Model", exact: true });
      await picker.getByRole("listbox").waitFor();
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "hidden" });
      await dialog.waitFor();
      assert.ok(await model.evaluate(el => el === document.activeElement), "model menu returns focus to its row");
    }
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await close.focus();
    await page.keyboard.press("Shift+Tab");
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)), "focus stays inside the sheet");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await trigger.evaluate(el => el === document.activeElement), "sheet restores trigger focus");
    await page.close();
    console.log(`PASS composer settings ${width}px / ${theme}`);
  }
} finally {
  await browser.close();
}
