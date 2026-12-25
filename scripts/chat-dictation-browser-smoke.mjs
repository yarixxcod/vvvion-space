// Run against an isolated VVVion app with no real provider credentials.
// Fakes microphone hardware and the S2T HTTP response, but uses the real chat composer.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = new URL(checkedUrl(process.argv[2] || "http://127.0.0.1:8080/"));
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, locale: "ru-RU", serviceWorkers: "block", reducedMotion: "reduce"});
  let posts = 0, statusChecks = 0, ready = true, responseGate = null, resolveResponse = null;
  await context.addInitScript(() => {
    window.recordedTracks = 0;
    window.nativeSpeechCalls = 0;
    window.SpeechRecognition = window.webkitSpeechRecognition = function () {
      window.nativeSpeechCalls++;
      throw Error("Browser speech recognizer must not be used");
    };
    Object.defineProperty(navigator, "mediaDevices", {value: {
      async getUserMedia() {
        window.recordedTracks++;
        return {getTracks: () => [{stop() {window.recordedTracks--;}}]};
      },
    }, configurable: true});
    window.MediaRecorder = class {
      static isTypeSupported(type) {return type === "audio/ogg;codecs=opus";}
      constructor(stream, options) {this.state = "inactive"; this.mimeType = options.mimeType;}
      start() {this.state = "recording";}
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable?.({data: new Blob([new Uint8Array(1024)], {type: this.mimeType})});
          this.onstop?.();
        });
      }
    };
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base.origin) return route.abort();
    if (url.pathname !== "/api/transcribe") return route.continue();
    if (request.method() === "GET") {
      statusChecks++;
      return route.fulfill({json: {ready}});
    }
    posts++;
    assert.equal(request.method(), "POST");
    assert.equal(request.headers()["x-vvvion-partial"], undefined);
    assert.match(request.postDataBuffer().toString(), /filename="dictation\.ogg"/);
    if (responseGate) await responseGate;
    return route.fulfill({json: {text:"добавленный текст"}}).catch(() => {});
  });
  const page = await context.newPage();
  await page.goto(new URL("/?app=1&lang=ru", base).href, {waitUntil: "domcontentloaded"});
  const input = page.locator("textarea#composer");
  const visible = name => page.getByRole("button", {name}).filter({visible:true});
  const mic = () => visible(/^Диктовать текст/);
  const phase = (value) => page.locator(`[data-dictation="${value}"]`).filter({visible:true});
  await input.waitFor();
  await page.waitForFunction(() => !document.querySelector("textarea#composer")?.disabled);
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:844});
    await input.fill("Черновик\n");
    await mic().waitFor();
    await mic().click();
    await phase("rec").waitFor();
    await input.fill("Черновик\nправка");
    assert.equal(await visible("Отправить").isEnabled(), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
    // A single final POST, not repeated uploads of partial audio.
    const before = posts;
    await page.waitForTimeout(3000);
    assert.equal(posts, before);
    await visible("Закончить диктовку").click();
    await page.waitForFunction(() => document.querySelector("textarea#composer").value === "Черновик\nправка добавленный текст");
    await phase("idle").waitFor();
    assert.equal(posts, before + 1);
    assert.equal(await page.evaluate(() => window.recordedTracks), 0);
    assert.equal(await page.evaluate(() => window.nativeSpeechCalls), 0);
  }
  await page.setViewportSize({width:390,height:844});
  await input.fill("Не менять");
  await mic().click();
  await phase("rec").waitFor();
  await visible("Отменить диктовку").click();
  await phase("idle").waitFor();
  assert.equal(posts, 3);
  assert.equal(await input.inputValue(), "Не менять");
  assert.equal(await page.evaluate(() => window.recordedTracks), 0);

  // Cancel while provider response is pending: stale response cannot modify draft.
  responseGate = new Promise(resolve => {resolveResponse = resolve;});
  await mic().click();
  await phase("rec").waitFor();
  await visible("Закончить диктовку").click();
  await phase("work").waitFor();
  await page.waitForTimeout(300);
  await visible("Отменить диктовку").click();
  resolveResponse();
  await phase("idle").waitFor();
  await page.waitForTimeout(300);
  assert.equal(await input.inputValue(), "Не менять");
  assert.equal(await page.evaluate(() => window.recordedTracks), 0);
  responseGate = null;
  ready = false;
  await mic().click();
  await phase("idle").waitFor();
  assert.equal(await page.evaluate(() => window.recordedTracks), 0);
  assert.equal(posts, 4);
  assert.equal(statusChecks, 6);
  assert.equal(await input.inputValue(), "Не менять");
  console.log("Dictation: 320/390/1280, draft edits preserved, one configured S2T call, no native recognizer, cancel during recording/response, no model.");
} finally {
  await browser.close();
}
