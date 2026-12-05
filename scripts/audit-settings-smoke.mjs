#!/usr/bin/env node
// Run against an auth-enabled, disposable local preview. Does not create an account.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.env.VVVION_TEST_URL || "http://127.0.0.1:8789/");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const url = (path) => new URL(path, base).href;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ["--disable-gpu", "--no-zygote"] : [],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10_000);
  const mobileMenu = () => page.locator(".app-root header").getByRole("button", { name: "More", exact: true }).click();
  const settings = async () => {
    await mobileMenu();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    return page.getByRole("dialog", { name: "Settings" });
  };
  await page.goto(url("/?lang=en"));
  let dialog = await settings();
  await dialog.getByRole("heading", { name: "Chat background" }).waitFor();
  await dialog.getByRole("button", { name: "Warm A warm, solid background" }).click();
  await dialog.getByRole("button", { name: "Face “Moon”" }).click();
  await dialog.getByRole("button", { name: "Thinking", exact: true }).click();
  assert.equal(await dialog.getByRole("button", { name: "Thinking", exact: true }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByRole("button", { name: "Face “Moon”" }).getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.getByText("Камешек", { exact: true }).count(), 0);
  const done = dialog.getByRole("button", { name: "Done", exact: true });
  const box = await done.boundingBox();
  assert.ok(box && box.height >= 44 && box.y + box.height <= 844);
  const regional = process.env.VVVION_TEST_REGIONAL === "true";
  if (regional) {
    const options = dialog.getByRole("navigation", { name: "Site region" });
    assert.equal(await options.getByRole("link", { name: "Automatic", exact: true }).getAttribute("aria-current"), "true");
    await dialog.getByText("Automatic uses your IP address to determine your country.", { exact: false }).waitFor();
  }
  await done.click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  dialog = await settings();
  assert.equal(await dialog.getByRole("button", { name: "Warm A warm, solid background" }).getAttribute("aria-pressed"), "true");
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
    dialog = await settings();
    const options = dialog.getByRole("navigation", { name: "Site region" });
    assert.equal(await options.getByRole("link", { name: "Main site", exact: true }).getAttribute("aria-current"), "true");
    assert.equal(await options.getByRole("link", { name: "Automatic", exact: true }).getAttribute("aria-current"), null);
  }
  console.log("Settings localization, retained appearance, regional selector, and single Circle sign-up layer passed.");
} finally {
  await browser.close();
}
