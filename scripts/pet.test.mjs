import assert from "node:assert/strict";
import { createServer } from "vite";

/** The pet: buying food, meals, joy that falls, days of care and what they bring. */
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.BETTER_AUTH_SECRET = "pet-test-secret-pet-test-secret-pet-test";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const core = await vite.ssrLoadModule("/src/lib/pet/pet-core.ts");
  const pet = await vite.ssrLoadModule("/src/lib/pet/pet.server.ts");
  const shop = await vite.ssrLoadModule("/src/lib/pay/shop.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const HOUR = 3_600_000, DAY = 24 * HOUR, start = Date.UTC(2027, 0, 10, 9);

  // ---------- the rules ----------
  assert.equal(core.joyNow(100, start, start + 10 * HOUR), 85);
  assert.equal(core.joyNow(10, start, start + 100 * HOUR), 0);
  assert.equal(core.joyNow(50, start, start - HOUR), 50, "a clock that went back gives nothing");
  assert.equal(core.careDay(Date.UTC(2027, 0, 10, 21, 30)), "2027-01-11");
  const apple = core.foodOf("apple"), cookie = core.foodOf("cookie");
  assert.equal(core.joyOf(apple, "moon", null), 8);
  assert.equal(core.joyOf(apple, "moon", "apple"), 5, "the same twice in a row is boring");
  assert.equal(core.joyOf(cookie, "pebble", null), 17, "the favourite one gives more");
  assert.equal(core.foodCost(5, 1), 5);
  assert.equal(core.foodCost(5, 100), 425);
  assert.ok(core.foodCost(5, 10) < 50);
  for (const count of [0, -1, 1.5, 101, Number.NaN]) assert.throws(() => core.foodCost(5, count));
  let way = { streak: 0, best: 0, rests: 1, run: 0, day: null };
  const day = (n) => new Date(start + n * DAY).toISOString().slice(0, 10);
  way = core.goodDay(way, day(0));
  assert.deepEqual([way.streak, way.run, way.rests], [1, 1, 1]);
  assert.equal(core.goodDay(way, day(0)), way);
  way = core.goodDay(way, day(2));
  assert.deepEqual([way.streak, way.rests], [2, 0], "one missed day is covered");
  assert.equal(core.streakNow(way, day(4)), 0);
  way = core.goodDay(way, day(4));
  assert.deepEqual([way.streak, way.run, way.best], [1, 2, 2]);
  for (let n = 5; n <= 34; n++) way = core.goodDay(way, day(n));
  assert.deepEqual([way.streak, way.run, core.placeOf(way.streak), way.rests], [31, 3, 1, 2], "after thirty days a new round begins");
  assert.equal(core.petName("  <b>Шарик\u0007  Бо </b>  и очень длинно"), "bШарик Бо /b и о".slice(0, 16));

  // ---------- the shop ----------
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('pa', 'A', 'pa@example.test', true), ('pb', 'B', 'pb@example.test', false)`;
  await pet.petState("pa", start); await pet.petState("pb", start);
  const catalog = await shop.shopCatalog();
  assert.equal(catalog.items.filter((item) => item.section === "food").length, core.FOODS.length);
  const id = () => crypto.randomUUID(), order = id();
  let bought = await shop.purchaseSku("pa", "food:apple", order, 100);
  assert.equal(bought.status, 200, JSON.stringify(bought.body));
  assert.equal(bought.body.balance, 1000 - 425);
  bought = await shop.purchaseSku("pa", "food:apple", order, 100);
  assert.equal(bought.body.balance, 575, "the same order is paid once");
  assert.equal((await shop.purchaseSku("pa", "food:apple", order, 5)).status, 409);
  for (const count of [0, 101, 2.5, Number.NaN]) assert.notEqual((await shop.purchaseSku("pa", "food:apple", id(), count)).status, 200);
  assert.equal((await shop.purchaseSku("pa", "food:stone", id())).status, 400);
  assert.equal((await shop.purchaseSku("pa", "premium", id(), 2)).status, 400);
  assert.equal((await shop.purchaseSku("pa", "food:sushi", id(), 100)).status, 402);
  const [ledger] = await sql`select amount::int as amount from wallet_ledger where user_id = 'pa' and kind = 'shop_other'`;
  assert.equal(ledger.amount, -425);
  await sql`update shop_prices set price = 50 where sku = 'food:milk'`;
  bought = await shop.purchaseSku("pa", "food:milk", id(), 2);
  assert.equal(bought.body.balance, 475, "the price of the admin panel is the one that is paid");
  await sql`update shop_prices set enabled = false where sku = 'food:burger'`;
  assert.equal((await shop.purchaseSku("pa", "food:burger", id())).status, 400);
  await sql`update pet_food set count = 480 where user_id = 'pa' and food = 'apple'`;
  await sql`update wallets set balance = 100000 where user_id = 'pa'`;
  assert.equal((await shop.purchaseSku("pa", "food:apple", id(), 50)).status, 409);
  assert.equal((await sql`select balance::int as balance from wallets where user_id = 'pa'`)[0].balance, 100000, "a refused purchase costs nothing");

  // ---------- meals ----------
  await sql`update pets set joy = 60, joy_at = ${new Date(start).toISOString()}::timestamptz where user_id = 'pa'`;
  await assert.rejects(pet.petAct("pa", { action: "feed", food: "pizza" }, start), /закончилось/);
  let state = await pet.petAct("pa", { action: "feed", food: "apple" }, start);
  assert.deepEqual([state.joy, state.gained, state.caredToday, state.gifts.length], [68, 8, false, 0]);
  await sql`insert into pet_food (user_id, food, count) values ('pa', 'sushi', 100), ('pa', 'cookie', 100) on conflict (user_id, food) do update set count = 100`;
  state = await pet.petAct("pa", { action: "feed", food: "cookie" }, start);
  assert.deepEqual([state.joy, state.caredToday, state.path.day], [85, true, 1]);
  state = await pet.petAct("pa", { action: "feed", food: "sushi" }, start);
  assert.equal(state.joy, 100);
  await assert.rejects(pet.petAct("pa", { action: "feed", food: "sushi" }, start), /сыт/);
  assert.equal(state.foods.find((food) => food.id === "sushi").count, 99);
  const both = await Promise.allSettled([1, 2, 3].map(() => pet.petAct("pa", { action: "treat" }, start)));
  assert.equal(both.filter((item) => item.status === "fulfilled").length, 1, "one treat a day");
  for (let n = 0; n < 8; n++) state = await pet.petAct("pa", { action: "stroke" }, start + 10 * HOUR);
  assert.deepEqual([state.joy, state.strokes], [95, 0], "five strokes a day");

  // ---------- thirty days of care ----------
  const seen = [];
  for (let n = 1; n < 30; n++) {
    state = await pet.petAct("pa", { action: "feed", food: n % 2 ? "cookie" : "sushi" }, start + n * DAY);
    for (const gift of state.gifts) seen.push(`${gift.day}:${gift.vubli}:${gift.premiumDays}`);
    if (!state.caredToday) state = await pet.petAct("pa", { action: "feed", food: "sushi" }, start + n * DAY);
    for (const gift of state.gifts) if (!seen.includes(`${gift.day}:${gift.vubli}:${gift.premiumDays}`)) seen.push(`${gift.day}:${gift.vubli}:${gift.premiumDays}`);
  }
  assert.deepEqual(seen, ["3:20:0", "7:50:0", "14:100:0", "21:150:0", "30:0:14"]);
  assert.equal(state.path.streak, 30);
  assert.ok(state.path.marks.every((mark) => mark.done) && state.path.marks[4].premiumDays === 14);
  const [grant] = await sql`select source, extract(epoch from until_at - now()) / 86400 as days from premium_grants where user_id = 'pa'`;
  assert.ok(grant.source === "pet" && Number(grant.days) > 13.9 && Number(grant.days) < 14.1);
  assert.deepEqual((await sql`select code from achievements where user_id = 'pa' and code like 'pet-%' order by code`).map((row) => row.code), ["pet-month", "pet-week"]);
  assert.equal((await sql`select count(*)::int as n from pet_rewards where user_id = 'pa'`)[0].n, 5);
  // The next round ends with vubles: Premium for care comes once in three months.
  state = await pet.petState("pa", start + 35 * DAY);
  assert.deepEqual([state.path.day, state.path.marks[4].premiumDays, state.path.marks[4].vubli], [0, 0, 300]);

  // ---------- a person without a confirmed mail ----------
  await sql`update pets set joy = 90, streak = 29, best = 29, run = 1, joy_at = ${new Date(start).toISOString()}::timestamptz, care_day = ${core.careDay(start - DAY)}::date where user_id = 'pb'`;
  await sql`insert into pet_food (user_id, food, count) values ('pb', 'apple', 1)`;
  state = await pet.petAct("pb", { action: "feed", food: "apple" }, start);
  assert.deepEqual(state.gifts, [{ day: 30, vubli: 300, premiumDays: 0, badge: "pet-month" }]);
  assert.equal((await sql`select 1 from premium_grants where user_id = 'pb'`).length, 0);
  await pet.petAct("pb", { action: "remind", on: true }, start);
  assert.equal(await pet.remindPets(start), 0);
  assert.equal(await pet.remindPets(start + DAY), 1);

  // ---------- gifts for others, as the programs for a computer send them ----------
  const { mobileShop, shopAct } = await vite.ssrLoadModule("/src/lib/mobile/money.server.ts");
  await sql`insert into user_handles (user_id, handle) values ('pb', 'friend_b') on conflict (user_id) do update set handle = 'friend_b'`;
  await sql`insert into shop_prices (sku, title, note, section, price, enabled) values ('gift:rose', 'Роза', '', 'gifts', 100, true) on conflict (sku) do update set price = 100, enabled = true`;
  await sql`update wallets set balance = 1000 where user_id = 'pa'`;
  assert.ok((await mobileShop("pa")).gifts.some((gift) => gift.sku === "gift:rose" && gift.section === "gifts"));
  const gift = { action: "gift", sku: "gift:rose", to: "@friend_b", note: "Держи", order: crypto.randomUUID() };
  await shopAct("pa", gift); await shopAct("pa", gift);
  assert.equal((await sql`select balance::int as balance from wallets where user_id = 'pa'`)[0].balance, 900, "the same order is paid once");
  assert.deepEqual((await sql`select to_id, note from gift_receipts where from_id = 'pa'`)[0], { to_id: "pb", note: "Держи" });
  await assert.rejects(() => shopAct("pa", { ...gift, sku: "premium", order: crypto.randomUUID() }));
  await assert.rejects(() => shopAct("pa", { ...gift, to: "@nobody_here", order: crypto.randomUUID() }));
  console.log("pet: ok");
} finally { await vite.close(); }
