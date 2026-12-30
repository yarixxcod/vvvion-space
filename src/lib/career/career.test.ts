import assert from "node:assert/strict";
import test from "node:test";
import { act, awayMs, critEvery, DAY_GOALS, freshCareer, GEAR, money, notesOpen, ORDERS, pagesOpen, perSecond, perTap, readActs, readCareer, ready, settle, STAGES, UPGRADES, type Career } from "./career.ts";
import { careerAsk, playCareer } from "./career.server.ts";
import type { GameSql } from "../games/payout.ts";

const NOW = Date.parse("2026-12-30T08:00:00Z");
const rich = (more: Partial<Career> = {}): Career => ({ ...freshCareer(NOW), cash: 1e15, room: 2_000, ...more });

test("the ladder has fifteen places, a choice at every step and texts in three languages", () => {
  assert.equal(STAGES.length, 15);
  STAGES.forEach((stage, at) => {
    assert.ok(stage.goal > 0 && stage.base > (STAGES[at - 1]?.base ?? 0));
    assert.equal(Boolean(stage.a && stage.b), at > 0);
    for (const words of [stage.name, stage.title, stage.text]) assert.ok(words.ru && words.en && words.kk);
  });
  assert.equal(new Set([...UPGRADES, ...GEAR].map((one) => one.id)).size, UPGRADES.length + GEAR.length);
});

test("every figure has a skeleton and every chapter two notes that open one after another", () => {
  for (const { rig, pages } of STAGES) {
    assert.ok(rig.l < rig.mid && rig.mid < rig.r && rig.hip > rig.mouth[1]! && rig.eyes[1]! < rig.mouth[1]!);
    assert.ok(/^#[0-9a-f]{6}$/.test(rig.skin) && /^#[0-9a-f]{6}$/.test(rig.lip));
    assert.equal(pages.length, 2);
    for (const page of pages) assert.ok(page.ru && page.en && page.kk && ["joy", "laugh", "cry"].includes(page.mood));
  }
  // The last of every seven is the important guest.
  assert.equal(ORDERS.length % 7, 0);
  const s = rich({ stage: 2, xp: STAGES[1]!.goal * .4 });
  assert.deepEqual([pagesOpen(s, 0), pagesOpen(s, 1), pagesOpen(s, 2), notesOpen(s)], [2, 1, 0, 3]);
  assert.equal(notesOpen(rich({ branches: 1 })), 30);
});

test("taps faster than a finger are not counted", () => {
  const start = freshCareer(NOW);
  const cheat = settle(start, NOW + 1_000, 100_000);
  assert.equal(cheat.taps, 74);
  assert.equal(settle(cheat, NOW + 1_000, 50).taps, 74);
  assert.equal(settle(start, NOW - 5_000, 0).at, NOW);
});

test("the team works without Vova, but only for its shift", () => {
  const s = rich({ stage: 3, up: { helper: 10 } });
  const day = settle(s, NOW + 24 * 3_600_000, 0);
  assert.equal(Math.round(day.total), Math.round((perSecond(s) * awayMs(s)) / 1000));
  const longer = rich({ stage: 3, up: { helper: 10, schedule: 2 } });
  assert.ok(settle(longer, NOW + 24 * 3_600_000, 0).total > day.total);
});

test("nothing is bought without money, before its time or twice", () => {
  assert.equal(act(freshCareer(NOW), { t: "buy", id: "smile" }, NOW), null);
  assert.equal(act(rich(), { t: "buy", id: "venue" }, NOW), null);
  assert.equal(act(rich(), { t: "buy", id: "nope" }, NOW), null);
  const worn = act(rich(), { t: "gear", id: "cup" }, NOW)!;
  assert.deepEqual(worn.gear, ["cup"]);
  assert.equal(act(worn, { t: "gear", id: "cup" }, NOW), null);
  assert.ok(perTap(worn) > perTap(rich()));
  assert.ok(critEvery(rich({ up: { luck: 10 } })) >= 2);
});

test("a promotion needs the whole bar and starts the next one from zero", () => {
  assert.equal(act(rich(), { t: "up", pick: "a" }, NOW), null);
  const full = rich({ xp: STAGES[0]!.goal });
  assert.ok(ready(full));
  const next = act(full, { t: "up", pick: "b" }, NOW)!;
  assert.deepEqual([next.stage, next.xp, next.heart], [2, 0, 1]);
  assert.equal(act({ ...full, stage: 15, xp: STAGES[14]!.goal }, { t: "up", pick: "a" }, NOW), null);
  const city = act({ ...full, stage: 15, xp: STAGES[14]!.goal, taps: 9 }, { t: "branch" }, NOW)!;
  assert.deepEqual([city.stage, city.branches, city.cash, city.taps], [1, 1, 0, 9]);
});

test("orders wait their time and the plan of the day pays once", () => {
  const s = rich({ orderAt: NOW });
  const one = act(s, { t: "order" }, NOW, () => 0)!;
  assert.equal(one.orders, 1);
  assert.equal(act(one, { t: "order" }, NOW + 1_000), null);
  const done = { ...s, day: "2026-12-30", did: [...DAY_GOALS] as Career["did"] };
  const paid = act(done, { t: "day" }, NOW)!;
  assert.equal(act(paid, { t: "day" }, NOW), null);
  const tomorrow = settle(paid, NOW + 24 * 3_600_000, 0);
  assert.deepEqual([tomorrow.paid, tomorrow.did], [false, [0, 0, 0]]);
});

test("a broken save and a strange request do no harm", () => {
  const s = readCareer({ stage: 99, cash: "x", up: { smile: 1_000, bad: 5 }, gear: ["cup", "cup", 4], at: NOW + 1e9 }, NOW);
  assert.deepEqual([s.stage, s.cash, s.up, s.gear, s.at], [15, 0, { smile: 40 }, ["cup"], NOW]);
  assert.deepEqual(readActs([{ t: "buy" }, { t: "cash", id: "1" }, { t: "up", pick: "z" }, null]), [{ t: "up", pick: "a" }]);
  assert.throws(() => careerAsk({ taps: 1 }));
  assert.equal(careerAsk({ batch: "abcdefgh", taps: -5 }).taps, 0);
  assert.equal(money(12_340_000, "ru"), "12,3 млн");
  assert.equal(money(950, "en"), "950");
});

test("a repeated request counts nothing and a place pays Vubli once", async () => {
  let saved: { state: unknown; batch: string } = { state: rich({ xp: STAGES[0]!.goal }), batch: "" };
  const payouts = new Set<string>();
  const sql = { query: async (text: string, params: unknown[] = []) => {
    if (text.startsWith("select state")) return [saved];
    if (text.startsWith("update game_careers")) saved = { state: JSON.parse(String(params[1])), batch: String(params[2]) };
    if (text.includes("insert into game_payouts")) { const id = String(params[0]); if (payouts.has(id)) return []; payouts.add(id); return [{ id }]; }
    return [];
  } } as unknown as GameSql;
  const ask = careerAsk({ batch: "batch0001", taps: 10, acts: [{ t: "up", pick: "a" }] });
  const first = await playCareer(sql, "u", ask, NOW + 1_000);
  assert.deepEqual([first.state.stage, first.vub, first.state.taps], [2, STAGES[1]!.vub, 10]);
  const again = await playCareer(sql, "u", ask, NOW + 2_000);
  assert.deepEqual([again.state.stage, again.vub, again.state.taps], [2, 0, 10]);
  saved = { state: rich({ xp: STAGES[0]!.goal }), batch: "" };
  assert.equal((await playCareer(sql, "u", ask, NOW + 3_000)).vub, 0);
});
