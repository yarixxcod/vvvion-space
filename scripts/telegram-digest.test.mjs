import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { digestClock, digestCommand, digestSlot } from "../src/lib/social/telegram-digest.ts";

test("Telegram digest weather and subscription require explicit opt-in", () => {
  assert.deepEqual(digestCommand(""), { action: "status" });
  assert.deepEqual(digestCommand("off"), { action: "off" });
  assert.deepEqual(digestCommand("on"), { action: "on", minute: 480, tz: undefined, weather: false });
  assert.deepEqual(digestCommand("ON 07:35 Asia/Almaty weather"),
    { action: "on", minute: 455, tz: "Asia/Almaty", weather: true });
  for (const value of ["off now", "on 24:00", "on 03:65", "on 08:00 no-such-zone", "on 08:00 Asia/Almaty extra"]) {
    assert.deepEqual(digestCommand(value), { action: "help" });
  }
  assert.equal(digestClock(455), "07:35");
});

test("Local schedule uses civil midnight, skips missed sends, and honors DST day length", () => {
  const pref = { minute: 480, tz: "Asia/Almaty" };
  const early = digestSlot(new Date("2026-12-06T02:59:00Z"), pref);
  assert.equal(early.localDay, "2026-12-06");
  assert.equal(early.first.toISOString(), "2026-12-06T03:00:00.000Z");
  assert.equal(early.dayStart.toISOString(), "2026-12-05T19:00:00.000Z");
  assert.equal(early.ready, false);
  const due = digestSlot(new Date("2026-12-06T03:10:00Z"), pref);
  assert.equal(due.ready, true);
  assert.equal(due.first.toISOString(), "2026-12-07T03:00:00.000Z");
  assert.equal(digestSlot(new Date("2026-12-06T07:01:00Z"), pref).ready, false);
  const dst = digestSlot(new Date("2026-03-08T12:00:00Z"), { minute: 480, tz: "America/New_York" });
  assert.equal(dst.dayEnd.getTime() - dst.dayStart.getTime(), 23 * 3_600_000);
});

test("Digest migration associates consent with the link and keeps one receipt until user deletion", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table "user" (id text primary key);
      create table telegram_links (user_id text primary key references "user" (id), chat_id text unique not null);
      insert into "user" values ('a'), ('b');
      insert into telegram_links values ('a', '10')`);
    const migration = await readFile(new URL("../migrations/0075_telegram_digest.sql", import.meta.url), "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const addPref = (user) => db.query(`insert into telegram_digest_prefs values ($1, '10', 'nonce', 480, 'UTC', false, now())`, [user]);
    await addPref("a");
    await assert.rejects(() => addPref("b"), { code: "23503" });
    const claim = () => db.query(`insert into telegram_digest_claims values ('a', '2026-12-06') on conflict do nothing returning user_id`);
    assert.equal((await claim()).rows.length, 1);
    assert.equal((await claim()).rows.length, 0);
    await db.exec("delete from telegram_links where user_id = 'a'");
    assert.equal((await db.query("select user_id from telegram_digest_prefs")).rows.length, 0);
    assert.equal((await claim()).rows.length, 0);
    await db.exec(`delete from "user" where id = 'a'`);
    assert.equal((await db.query("select user_id from telegram_digest_claims")).rows.length, 0);
  } finally {
    await db.close();
  }
});
