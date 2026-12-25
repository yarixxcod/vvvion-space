import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const url = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
url.searchParams.set("lang", "en");
url.searchParams.set("app", "1");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(15000);
  let remaining = 1;
  let requests = 0;
  const settle = "Без аккаунта можно задать только 3 вопроса. Создайте аккаунт или войдите, чтобы продолжить.";
  await page.route("**/api/chat", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({json: {limited: true, remaining}});
    requests++;
    remaining = 0;
    return route.fulfill({status:429, json:{message:settle}});
  });
  await page.goto(url.href);
  await page.getByText("Questions without signing in: 1 of 3 left, pictures: 0").waitFor();
  await page.locator("#composer").fill("Local guest limit regression");
  await page.getByRole("button", {name:"Send",exact:true}).click();
  const gate = page.getByRole("dialog").filter({has: page.getByRole("button", {name:"Back to chat", exact: true})});
  await gate.waitFor();
  await gate.getByRole("button",{name:"Back to chat",exact:true}).click();
  await gate.waitFor({state:"hidden"});
  await page.getByText(/You’re out of guest questions/).waitFor();
  assert.equal(await page.locator("#composer").isDisabled(),true);
  await page.reload();
  await page.getByText(/You’re out of guest questions/).waitFor();
  assert.equal(await page.getByRole("dialog").count(),0,"quota lookup does not reopen auth");
  assert.equal(requests,1,"no second request was sent");
  await page.locator('[data-tour="history"]').click();
  await page.locator("#history-search").waitFor();
  console.log("Guest can dismiss auth, keep reading, and open history; exhausted quota stays closed to sends.");
} finally {
  await browser.close();
}
