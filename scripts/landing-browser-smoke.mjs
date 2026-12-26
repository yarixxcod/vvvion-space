// The page a visitor without an account gets on "/": content without JavaScript, the example, and the first question reaching the chat.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:18080"));
const at = (path) => new URL(path, base).href;
const html = async (path, headers = {}) => (await fetch(at(path), { headers })).text();
const titles = { ru: "Чат с ИИ, который доводит дело до готового файла", en: "The AI chat that hands you the finished file", kk: "Істі дайын файлға дейін жеткізетін ЖИ чаты" };

for (const [lang, title] of Object.entries(titles)) {
  const page = await html(`/?lang=${lang}`);
  assert.ok(page.includes(title), `${lang}: heading is in the HTML itself`);
  assert.ok(page.includes(`<html lang="${lang}"`), `${lang}: document language`);
  assert.ok(/"@type":"FAQPage"/.test(page), `${lang}: questions for search engines`);
  assert.ok(new RegExp(`rel="canonical" href="https://vvvion.space/\\?lang=${lang}"`).test(page), `${lang}: canonical address`);
}
const words = (page) => page.replace(/&amp;/g, "&").replace(/&quot;/g, '"');
for (const topic of ["presentations", "images", "documents", "spreadsheets", "telegram"]) for (const lang of ["ru", "en", "kk"]) {
  const page = words(await html(`/ai/${topic}?lang=${lang}`));
  const title = /<title[^>]*>([^<]+)/.exec(page)?.[1];
  assert.ok(title && page.includes(`rel="canonical" href="https://vvvion.space/ai/${topic}?lang=${lang}"`), `${topic} ${lang}: title and address`);
  assert.ok(page.includes(`property="og:image" content="https://vvvion.space/og-${lang}.jpg"`), `${topic} ${lang}: link picture`);
  const description = /<meta name="description" content="([^"]+)"/.exec(page)?.[1];
  assert.ok(description && page.includes(`property="og:description" content="${description}"`), `${topic} ${lang}: link description`);
  assert.ok(/<h1>[^<]+<\/h1>/.test(page) && /"@type":"BreadcrumbList"/.test(page) && /"@type":"FAQPage"/.test(page), `${topic} ${lang}: content`);
}
assert.equal((await fetch(at("/ai/nothing-here"))).status, 404);
for (const file of ["/og-ru.jpg", "/og-en.jpg", "/og-kk.jpg", "/start/cafe-1152.webp", "/start/glass-640.webp"]) assert.equal((await fetch(at(file))).status, 200, file);
const map = await html("/sitemap.xml");
for (const [, url] of map.matchAll(/<loc>https:\/\/vvvion\.space([^<]+)/g)) if (url !== "/legal") assert.equal((await fetch(at(url.replace(/&amp;/g, "&")))).status, 200, `sitemap: ${url}`);
assert.ok(!(await html("/?lang=ru", { "user-agent": "Mozilla/5.0 VVVionDesktop/0.6.0" })).includes(titles.ru), "the desktop app opens the chat");
assert.ok(!(await html("/?app=1&lang=ru")).includes(titles.ru), "the chat address opens the chat");
const quota = await (await fetch(at("/api/chat"))).json();
assert.deepEqual([quota.remaining, quota.pictures], [3, 1], "three questions and a picture for a new visitor");

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const visit = async (width, height, timezoneId = "Asia/Almaty") => {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block", reducedMotion: "reduce", timezoneId });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const errors = [];
    const sent = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && /hydrat|did not match/i.test(message.text())) errors.push(message.text()); });
    await page.route((url) => url.origin === base.origin && url.pathname.startsWith("/api/"), (route) => {
      const request = route.request();
      if (request.method() !== "POST" || new URL(request.url()).pathname !== "/api/chat") return route.continue();
      sent.push(request.postData() || "");
      return route.fulfill({ contentType: "text/event-stream", body: event("delta", { text: "Ответ для гостя" }) + event("done", {}) });
    });
    return { context, page, errors, sent };
  };

  for (const [width, height, lang] of [[320, 640, "kk"], [390, 844, "ru"], [820, 1100, "en"], [1440, 900, "ru"]]) {
    const { context, page, errors } = await visit(width, height);
    await page.goto(at(`/?lang=${lang}`), { waitUntil: "networkidle" });
    assert.equal(await page.locator("h1").innerText(), titles[lang]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: no sideways scrolling`);
    const slider = page.locator(".lp-range input");
    const before = await page.locator(".lp-paper").innerText();
    await slider.focus();
    await slider.press("ArrowRight");
    await page.waitForFunction((old) => document.querySelector(".lp-paper")?.innerText !== old, before);
    await page.getByRole("button", { name: "Excel", exact: true }).click();
    await page.getByText("=SUM(B2:B5)").waitFor();
    await page.locator("#apps").scrollIntoViewIfNeeded();
    assert.equal(await page.locator(".lp-apps li").count(), 4);
    assert.deepEqual(errors, [], `${width}: page errors`);
    await context.close();
  }

  for (const [zone, sign] of [["Asia/Almaty", "₸"], ["Europe/Moscow", "₽"], ["Europe/Berlin", "€"], ["America/New_York", "$"]]) {
    const { context, page, errors } = await visit(390, 844, zone);
    await page.goto(at("/?lang=en"), { waitUntil: "networkidle" });
    assert.ok((await page.locator(".lp-slide-total").innerText()).includes(sign), `${zone}: ${sign}`);
    assert.ok((await page.locator("#prices article").first().innerText()).includes(sign), `${zone}: price in ${sign}`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  const topicPage = await visit(320, 640);
  await topicPage.page.goto(at("/ai/spreadsheets?lang=ru"), { waitUntil: "networkidle" });
  assert.ok(await topicPage.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await topicPage.page.locator(".lp-other a").first().click();
  await topicPage.page.waitForURL(/\/ai\/presentations/);
  assert.deepEqual(topicPage.errors, []);
  await topicPage.context.close();

  const guest = await visit(390, 844);
  await guest.page.goto(at("/?lang=ru"), { waitUntil: "networkidle" });
  await guest.page.locator("#landing-ask").fill("Сколько планет в системе");
  await guest.page.getByRole("button", { name: "Спросить", exact: true }).click();
  await guest.page.locator("[data-chat-transcript]").getByText("Ответ для гостя").waitFor();
  assert.equal(guest.sent.filter((body) => body.includes("Сколько планет в системе")).length, 1, "the question is sent once");
  await guest.page.reload();
  await guest.page.locator("textarea#composer").waitFor();
  assert.equal(await guest.page.locator("#landing-ask").count(), 0, "a reload does not throw the visitor out of the chat");
  assert.deepEqual(guest.errors, []);
  await guest.context.close();

  const artist = await visit(1280, 800);
  await artist.page.goto(at("/?lang=ru"), { waitUntil: "networkidle" });
  await artist.page.getByRole("button", { name: "Картинка", exact: true }).click();
  await artist.page.locator("#landing-ask").fill("Лиса в лесу");
  await artist.page.getByRole("button", { name: "Нарисовать", exact: true }).click();
  for (let i = 0; i < 80 && !artist.sent.length; i += 1) await artist.page.waitForTimeout(250);
  assert.equal(artist.sent.length, 1, "the picture is asked for once");
  assert.ok(/Лиса в лесу/.test(artist.sent[0]) && /"image(?:Mode)?"\s*:\s*true|"mode"\s*:\s*"image"/.test(artist.sent[0]), `a picture request: ${artist.sent[0].slice(0, 200)}`);
  assert.deepEqual(artist.errors, []);
  await artist.context.close();
  console.log("Start page: three languages in the HTML, four widths, the example, a question and a picture handed to the chat.");
} finally {
  await browser.close();
}
