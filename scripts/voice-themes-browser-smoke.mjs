// Loopback only. A voice reply without its text, themes that colour the whole page, and the settings.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const screens = "/tmp/screens";
await mkdir(screens, { recursive: true });
const words = "Доброе утро! Рад тебя слышать.";
const seconds = 2;
const wav = Buffer.alloc(44 + 16_000 * seconds);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + 16_000 * seconds, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16_000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(16_000 * seconds, 40);
for (let i = 0; i < 8000 * seconds; i++) wav.writeInt16LE(Math.round(Math.sin(i / 6) * 9000 * Math.abs(Math.sin(i / 1500))), 44 + i * 2);
const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const reply = event("voicing", {}) + event("voice", { file: { id: "smoke-voice", name: "voice.ogg", mime: "audio/ogg", kind: "audio", size: wav.length, url: "/api/disk/smokevoice0123456789" } })
  + event("delta", { text: words }) + event("done", {});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", serviceWorkers: "block", hasTouch: true, isMobile: true });
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === "blob:" || url.protocol === "data:") return route.continue();
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname.startsWith("/api/disk/smokevoice")) return route.fulfill({ contentType: "audio/wav", body: wav });
    if (url.pathname !== "/api/chat") return route.continue();
    if (request.method() !== "POST") return route.fulfill({ json: { ok: true, limited: true, remaining: 3 } });
    return route.fulfill({ contentType: "text/event-stream", body: reply });
  });
  const page = await context.newPage();
  await page.goto(new URL("/?lang=ru", base).href);
  await page.locator("textarea#composer:not([disabled])").fill("Привет");
  await page.getByRole("button", { name: "Отправить", exact: true }).filter({ visible: true }).click();
  const player = page.getByRole("group", { name: "Голосовое от ИИ" });
  await player.waitFor();
  assert.equal(await page.locator("[data-chat-transcript]").getByText(words).count(), 0, "only the voice is shown");
  await player.getByRole("button", { name: "Воспроизвести" }).click();
  await player.getByRole("button", { name: "Пауза" }).waitFor();
  await player.getByRole("button", { name: "Показать текст" }).click();
  await player.getByText(words).waitFor();
  await page.screenshot({ path: `${screens}/voice.png` });
  await player.getByRole("button", { name: "Скрыть текст" }).click();
  assert.equal(await page.locator("[data-chat-transcript]").getByText(words).count(), 0);

  const look = () => page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return { accent: css.getPropertyValue("--accent").trim(), bg: css.getPropertyValue("--bg").trim(), bar: document.querySelector('meta[name="theme-color"]').content, light: document.documentElement.classList.contains("light") };
  });
  const settings = async () => { await page.evaluate(() => window.dispatchEvent(new CustomEvent("vv-account-panel", { detail: "settings" }))); return page.getByRole("dialog", { name: "Настройки системы" }); };
  const before = await look();
  let sheet = await settings();
  await sheet.getByRole("button", { name: "Океан", exact: true }).click();
  const ocean = await look();
  assert.notEqual(ocean.accent, before.accent, "the theme changes the accent, not only the wallpaper");
  assert.equal(ocean.bar, ocean.bg, "browser bar follows the theme");
  await sheet.getByRole("button", { name: "Как на устройстве", exact: true }).click();
  assert.equal((await look()).light, true);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => !document.documentElement.classList.contains("light"));
  await page.screenshot({ path: `${screens}/themes.png` });
  await page.reload();
  await page.locator("textarea#composer:not([disabled])").waitFor();
  assert.deepEqual(await look(), ocean, "theme and mode survive a reload");
  await page.locator("[data-chat-transcript]").waitFor().catch(() => undefined);
  await page.screenshot({ path: `${screens}/ocean.png` });

  await page.getByRole("button", { name: "Ещё", exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Настройки ИИ-чата" }).click();
  sheet = page.getByRole("dialog", { name: "Настройки ИИ-чата" });
  await sheet.getByRole("switch", { name: "Живые голосовые", exact: true }).waitFor();
  assert.equal(await sheet.getByRole("switch", { name: "Живые голосовые", exact: true }).count(), 1);
  await page.screenshot({ path: `${screens}/settings-top.png` });
  await sheet.getByRole("switch", { name: "Живые голосовые", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${screens}/settings-tools.png` });
  assert.ok(await sheet.evaluate((node) => [...node.querySelectorAll("*")].every((item) => item.getBoundingClientRect().right <= innerWidth + 1)), "nothing sticks out");
  console.log("Voice reply without text, transcript toggle, whole-page themes, device mode and grouped AI settings passed.");
} finally {
  await browser.close();
}
