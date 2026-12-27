import assert from "node:assert/strict";
import test from "node:test";
import { isSoundPack, SOUND_PACKS, toneOf, TONES_ORIGIN } from "../notification-tones.ts";
import { clipText, mergePushSettings, PUSH_DEFAULTS, inQuietHours, plainText, publicNotifyIcon, subCopy, subRef, subWindow, validPushPath, validPushToken } from "./push-policy.ts";

test("push token length and control characters", () => {
  assert.equal(validPushToken("a".repeat(99)), false);
  assert.equal(validPushToken("a".repeat(100)), true);
  assert.equal(validPushToken(`${"a".repeat(100)}\n`), false);
  assert.equal(validPushToken("a".repeat(4097)), false);
});

test("push urls stay on a relative site path", () => {
  assert.equal(validPushPath("/chat/abc"), true);
  assert.equal(validPushPath("/messages/room-1"), true);
  assert.equal(validPushPath("https://vvvion.space/chat/abc"), false);
  assert.equal(validPushPath("//evil.example/chat"), false);
  assert.equal(validPushPath("/chat/../admin"), false);
  assert.equal(validPushPath("chat/abc"), false);
});

test("subscription windows do not overlap and the end date is the dedup key", () => {
  const now = Date.parse("2026-11-10T12:00:00.000Z");
  const day = 86_400_000;
  assert.equal(subWindow(now, now + 2.5 * day), "3d");
  assert.equal(subWindow(now, now + 0.5 * day), "1d");
  assert.equal(subWindow(now, now + 1.5 * day), null);
  assert.equal(subWindow(now, now - day), null);
  const ends = new Date("2026-11-13T08:00:00.000Z");
  assert.equal(subRef(ends), "2026-11-13");
  assert.equal(subCopy("mega", "3d").url, "/disk");
  assert.equal(subCopy("premium", "1d").body, "Премиум закончится завтра");
  assert.equal(clipText("  привет\nмир  ", 20), "привет мир");
  assert.equal(plainText("**Ответ** [сайт](https://vvvion.space) `код`"), "Ответ сайт код");
  assert.equal(publicNotifyIcon("/api/avatar/user-1?v=2"), "https://vvvion.space/api/avatar/user-1?v=2");
  assert.equal(publicNotifyIcon("https://vvvion.space/icon-192.png"), "https://vvvion.space/icon-192.png");
  assert.equal(publicNotifyIcon("https://evil.example/a.png"), undefined);
});

test("push settings save the Calendar category without resetting untouched preferences", () => {
  const current = { ...PUSH_DEFAULTS, messages: false, preview: true, quietFrom: 21, quietTo: 9 };
  const saved = mergePushSettings(current, { calendar: false, security: false, quietFrom: null, money: "false" });
  assert.deepEqual(saved, { ...current, calendar: false, security: true });
  assert.deepEqual(mergePushSettings(saved, { quietTo: 21 }), { ...saved, quietTo: 21 });
  assert.deepEqual(mergePushSettings(saved, { quietTo: 28 }), saved);
});

test("nobody is silenced without asking, and the night is the night of the person", () => {
  assert.equal(inQuietHours(PUSH_DEFAULTS, new Date("2026-12-27T21:05:00Z")), false);
  const night = { quietFrom: 23, quietTo: 8 };
  assert.equal(inQuietHours({ ...night, timeZone: "Asia/Almaty" }, new Date("2026-12-27T18:30:00Z")), true);
  assert.equal(inQuietHours({ ...night, timeZone: "Europe/Moscow" }, new Date("2026-12-27T18:30:00Z")), false);
  assert.equal(inQuietHours({ ...night, timeZone: "Not/AZone" }, new Date("2026-12-27T21:05:00Z")), true);
});

test("preserved and new notification tones are distinct and pinned", () => {
  for (const name of ["soft", "glass", "wood", "pulse", "drop", "orbit", "dawn", "chime"]) assert.ok(isSoundPack(name));
  assert.equal(isSoundPack("not-a-tone"), false);
  assert.equal(isSoundPack(null), false);
  const files = SOUND_PACKS.flatMap((pack) => (["message", "ready", "fail"] as const).map((name) => toneOf(pack, name)));
  assert.equal(new Set(files.map((file) => file.url)).size, SOUND_PACKS.length * 3);
  for (const { url, gain } of files) {
    assert.ok(url.startsWith(TONES_ORIGIN) && url.endsWith(".mp3"));
    assert.ok(gain > 0.3 && gain < 1.5);
  }
  // The address names an exact version: a CDN may keep it forever and it cannot change under us.
  assert.match(TONES_ORIGIN, /^https:\/\/cdn\.jsdelivr\.net\/npm\/[a-z-]+@\d+\.\d+\.\d+\//);
});
