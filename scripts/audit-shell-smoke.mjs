// Exercises the public chat shell without signing in or sending messages.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

try {
  for (const width of [320, 390, 1440]) {
    const url = new URL(base);
    url.searchParams.set("lang", "en");
    const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: width < 768 });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(url.href);
    const header = page.locator(".app-root header").first();
    await header.getByText("VVVion", { exact: true }).waitFor();
    assert.ok(await header.getByRole("button").filter({ visible: true }).count() >= 2);
    const circle = page.locator('[data-tour="place-chat"]:visible');
    await circle.getByText("Chats", { exact: true }).waitFor();
    const tour = page.getByRole("button", { name: "Take the tour", exact: true });
    const guest = page.locator(".guest-strip");
    await guest.getByText(/Questions without signing in/).waitFor();
    for (const control of [circle, tour, guest.getByRole("button", { name: "Sign in", exact: true })]) {
      const bounds = await control.boundingBox();
      assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44, `${width}: undersized control`);
    }
    const motion = await page.locator(".app-root .orb-a").evaluate(el => getComputedStyle(el).animationName);
    assert.equal(motion, "none");
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      return el && el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none";
    });
    assert.ok(focus, "first keyboard focus has a visible ring");

    const more = header.getByRole("button", { name: "More", exact: true });
    await more.click();
    const morePanel = page.getByRole("dialog", { name: "More", exact: true });
    await morePanel.getByText("More", { exact: true }).waitFor();
    const unread = morePanel.getByRole("link", { name: "There is an unread update" });
    if (await unread.count()) assert.ok((await unread.boundingBox()).height >= 44);
    await morePanel.getByLabel("Language: English", { exact: true }).click();
    await morePanel.getByRole("button", { name: "Русский" }).click();
    await page.waitForFunction(() => document.documentElement.lang === "ru");
    await page.keyboard.press("Escape");
    await page.waitForURL("**/?lang=ru");
    await page.reload();
    await header.getByRole("button", { name: "Ещё", exact: true }).waitFor();

    if (width < 768) {
      await page.locator('[data-tour="history"]').click();
      const history = page.locator("aside").filter({ has: page.locator("#history-search") });
      await history.getByText("Диалогов пока нет", { exact: true }).waitFor();
      await history.getByRole("button", { name: "Вход", exact: true }).waitFor();
      assert.equal(await history.getByRole("button", { name: "Ещё", exact: true }).count(), 0);
      const scrim = page.locator(".app-root button.bg-black\\/55").first();
      assert.ok(await scrim.isVisible(), "history scrim is visible");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, [], "no hydration/runtime page errors");
    await page.close();
    console.log(`PASS public shell at ${width}px`);
  }
} finally {
  await browser.close();
}
