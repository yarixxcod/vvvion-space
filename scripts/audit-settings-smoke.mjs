#!/usr/bin/env node
// Run against an auth-enabled, disposable local preview. Does not create an account.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.env.VVVION_TEST_URL || "http://127.0.0.1:8789/");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const url = (path) => new URL(path, base).href;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ["--disable-gpu", "--no-sandbox", "--no-zygote", ...(process.env.CHROMIUM_SINGLE_PROCESS === "1" ? ["--single-process"] : [])] : [],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10_000);
  await page.route("**/*", route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  const mobileMenu = () => page.locator(".app-root header").getByRole("button", { name: "More", exact: true }).click();
  const settings = async (name) => {
    const entry = page.getByRole("button", { name, exact: true });
    for (let i = 0; i < 4; i += 1) {
      await mobileMenu();
      if (await entry.waitFor({ timeout: 2_000 }).then(() => true, () => false)) break;
    }
    await entry.click();
    return page.getByRole("dialog", { name, exact: true });
  };
  await page.goto(url("/?lang=en"));
  const system = await settings("System settings");
  await system.getByRole("heading", { name: "Appearance themes", exact: true }).waitFor();
  await system.getByRole("button", { name: "Warm", exact: true }).click();
  const regional = process.env.VVVION_TEST_REGIONAL === "true";
  if (regional) {
    const options = system.getByRole("navigation", { name: "Site region" });
    assert.equal(await options.getByRole("link", { name: "Automatic", exact: true }).getAttribute("aria-current"), "true");
    await system.getByText("Automatic uses your IP address to determine your country.", { exact: false }).waitFor();
  }
  await system.getByRole("button", { name: "Close settings", exact: true }).click();
  await system.waitFor({ state: "hidden" });
  let dialog = await settings("AI chat settings");
  await dialog.getByRole("button", { name: "Face “Moon”" }).click();
  await dialog.getByRole("button", { name: "Thinking", exact: true }).click();
  assert.equal(await dialog.getByRole("button", { name: "Thinking", exact: true }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByRole("button", { name: "Face “Moon”" }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByText("Камешек", { exact: true }).count(), 0);
  const done = dialog.getByRole("button", { name: "Done", exact: true });
  const box = await done.boundingBox();
  assert.ok(box && box.height >= 44 && box.y + box.height <= 844);
  await done.click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  dialog = await settings("AI chat settings");
  assert.equal(await page.locator("html").getAttribute("data-paper"), "warm");
  assert.equal(await dialog.getByRole("button", { name: "Face “Moon”" }).getAttribute("aria-pressed"), "true");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();

  await page.getByRole("button", { name: "Circle", exact: true }).click();
  const circle = page.getByRole("dialog", { name: "Circle", exact: true });
  const signup = circle.getByRole("heading", { name: "Create account", exact: true });
  await signup.waitFor();
  assert.equal(await page.locator('[role="dialog"][aria-modal="true"]:visible').count(), 1);
  const formHeading = await signup.boundingBox();
  assert.ok(formHeading && formHeading.y < 140, "registration starts near the top");
  assert.ok(await circle.evaluate((node) => node.contains(document.activeElement)));
  await circle.getByRole("button", { name: "Back to chat", exact: true }).click();
  await circle.waitFor({ state: "hidden" });

  await page.goto(url("/login?lang=en"));
  const back = page.getByRole("link", { name: "Back to chat", exact: true });
  await back.waitFor();
  assert.equal(await back.getAttribute("href"), "/?lang=en");

  if (regional) {
    await page.context().addCookies([{ name: "__Host-vvvion_region", value: "main",
      domain: base.hostname, path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
    await page.goto(url("/?lang=en"));
    dialog = await settings("System settings");
    const options = dialog.getByRole("navigation", { name: "Site region" });
    assert.equal(await options.getByRole("link", { name: "Main site", exact: true }).getAttribute("aria-current"), "true");
    assert.equal(await options.getByRole("link", { name: "Automatic", exact: true }).getAttribute("aria-current"), null);
  }
  console.log("Settings localization, retained appearance, regional selector, and single Circle sign-up layer passed.");
} finally {
  await browser.close();
}
