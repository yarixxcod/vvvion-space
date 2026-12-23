import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { claimLeague, finishRun, readArena, startRun } from "./arena.server.ts";
import { readPurse, settleStall, stallClaim, type GameSql } from "./payout.ts";
import { DAILY_TRIES, dayKey, shiftDay, weekStart, type DailyGame } from "./rewards.ts";
import { createRun, type RunGame } from "./run.ts";

let pg: PGlite;
const runner = (db: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): GameSql => ({
  query: async <T>(s: string, p?: unknown[]) => (await db.query(s, p)).rows as T[],
});
const tx = <T>(work: (sql: GameSql) => Promise<T>) => pg.transaction((db) => work(runner(db)));
const claim = (raw: unknown, user = "u1") => tx((sql) => settleStall(sql, user, raw));
const balance = async (user = "u1") => (await readPurse(runner(pg), user, "stall", 60)).balance;

before(async () => {
  pg = new PGlite();
  await pg.exec(`create table "user"(id text primary key, name text, image text);
    create table members(user_id text primary key, banned_at timestamptz);
    create table wallets(user_id text primary key,balance integer not null,last_grant_at timestamptz not null default now());
    create table game_payouts(id text primary key,user_id text not null,amount integer not null,game text not null,created_at timestamptz not null default now());
    create table wallet_transfers(id text primary key,from_id text,to_id text,amount integer not null,note text);
    alter table wallets add foreign key (user_id) references "user"(id);`);
  await pg.exec(readFileSync(new URL("../../../migrations/0103_arena_wallets_releases.sql", import.meta.url), "utf8"));
});
after(async () => pg.close());
beforeEach(async () => {
  await pg.exec(`truncate game_runs, game_days, game_streaks, wallet_transfers, game_payouts, wallets, members, "user" cascade;
    insert into "user" values ('u1','One',null),('u2','Two',null),('u3','Three',null);
    insert into wallets(user_id,balance) values ('u1',100),('u2',200),('u3',0);`);
});

test("the stall pays once for a ticket and keeps its pause and cap", async () => {
  const raw = { amount: 8, ticket: "receipt0001" };
  assert.equal((await claim(raw)).balance, 108);
  const retry = await claim(raw);
  assert.equal(retry.credited, false);
  assert.equal(retry.receipt, "duplicate");
  assert.equal((await pg.query("select * from wallet_transfers")).rows.length, 1);
  await assert.rejects(() => claim(raw, "u2"));
  await assert.rejects(() => claim({ amount: 4, ticket: "receipt0002" }), /Подождите/);
  await pg.exec("update game_payouts set created_at = now() - interval '2 hours', amount = 58");
  await assert.rejects(() => claim({ amount: 4, ticket: "receipt0003" }), /Лимит/);
  await pg.exec("update game_payouts set created_at = now() - interval '25 hours'");
  assert.equal((await claim({ amount: 4, ticket: "receipt0004" })).today, 4);
  for (const bad of [{ amount: 800, ticket: "receipt0009" }, { amount: NaN, ticket: "receipt0009" }, { amount: 8, ticket: "<bad>" }]) assert.throws(() => stallClaim(bad));
});

test("a failed ledger entry rolls back the balance and the receipt", async () => {
  await pg.exec(`insert into wallet_transfers values('stall-receipt0005',null,'u1',1,'test collision');`);
  await assert.rejects(() => claim({ amount: 8, ticket: "receipt0005" }));
  assert.equal(await balance(), 100);
  assert.equal((await pg.query("select * from game_payouts")).rows.length, 0);
});

const KEYS: Record<string, string[]> = { snake: ["r", "d", "l", "u"], tiles: ["d", "l", "r", "u"], blocks: ["p"],
  garden: Array.from({ length: 36 }, (_, i) => [i + 1, i + 6].filter((j) => j < 36).map((j) => String(i).padStart(2, "0") + String(j).padStart(2, "0"))).flat() };
/** A plain but valid round: tries the keys in turn. */
function playOut(game: RunGame, seed: number, most = 5000) {
  const run = createRun(game, seed);
  for (let i = 0; i < most && !run.over; i++) if (!KEYS[game]!.some((key) => run.play(key))) break;
  return run;
}
const age = (id: string) => pg.query("update game_runs set started_at = started_at - interval '1 hour' where id = $1", [id]);

test("a round is paid only after the server repeats it, and only once", async () => {
  const open = await tx((sql) => startRun(sql, "u1", { game: "tiles", daily: false }));
  const run = playOut("tiles", open.seed);
  await assert.rejects(() => tx((sql) => finishRun(sql, "u1", open.id, run.log)), /проверку/, "thousands of moves in a moment");
  await age(open.id);
  await assert.rejects(() => tx((sql) => finishRun(sql, "u2", open.id, run.log)), /не найден/);
  await assert.rejects(() => tx((sql) => finishRun(sql, "u1", open.id, "q")), /проверку/);
  await pg.query("update game_runs set seed = 42 where id = $1", [open.id]);
  const good = playOut("tiles", 42);
  const done = await tx((sql) => finishRun(sql, "u1", open.id, good.log));
  assert.equal(done.score, good.score);
  assert.equal(done.view.balance, 100 + done.rewards.reduce((sum, item) => sum + item.amount, 0));
  await assert.rejects(() => tx((sql) => finishRun(sql, "u1", open.id, good.log)), /уже засчитан/);
});

test("game caps leave room for the last part of a prize", async () => {
  await pg.exec("insert into game_payouts values ('old','u1',39,'mine',now())");
  const open = await tx((sql) => startRun(sql, "u1", { game: "mine", daily: false }));
  await age(open.id);
  // Open every safe cell the way the server will see it.
  const probe = createRun("mine", open.seed);
  probe.play("o40");
  probe.state.cells.forEach((cell, i) => { if (!cell.mine && !cell.open) probe.play(`o${String(i).padStart(2, "0")}`); });
  assert.equal(probe.won, true);
  const done = await tx((sql) => finishRun(sql, "u1", open.id, probe.log));
  assert.deepEqual(done.rewards.filter((item) => item.kind === "run"), [{ kind: "run", amount: 1 }]);
  assert.equal(done.capped, true);
});

test("the daily round: one seed for all, three tries, streak, quests and places", async () => {
  await pg.query("insert into game_days values ($1::date, 'garden', 77)", [dayKey()]);
  const results = [];
  for (const user of ["u1", "u2"]) {
    const open = await tx((sql) => startRun(sql, user, { daily: true }));
    assert.equal(open.seed, 77);
    await age(open.id);
    results.push(await tx((sql) => finishRun(sql, user, open.id, playOut("garden", 77).log)));
  }
  const [first] = results;
  assert.ok(first!.rewards.some((item) => item.kind === "streak" && item.amount === 3));
  assert.ok(first!.rewards.some((item) => item.quest === "daily"));
  assert.equal(first!.view.streak.days, 1);
  assert.equal(first!.view.triesLeft, DAILY_TRIES - 1);
  assert.deepEqual(results[1]!.view.today.map((row) => [row.place, row.id, row.me]), [[1, "u1", false], [2, "u2", true]]);
  await tx((sql) => startRun(sql, "u1", { daily: true }));
  await tx((sql) => startRun(sql, "u1", { daily: true }));
  await assert.rejects(() => tx((sql) => startRun(sql, "u1", { daily: true })), /закончились/);
  const again = await tx((sql) => startRun(sql, "u1", { game: "garden", daily: false }));
  await age(again.id);
  const repeat = await tx((sql) => finishRun(sql, "u1", again.id, playOut("garden", again.seed).log));
  assert.ok(!repeat.rewards.some((item) => item.kind === "streak" || item.quest === "daily"), "once a day");
});

test("the league prize is taken once and needs three players", async () => {
  const last = shiftDay(weekStart(dayKey()), -3);
  const add = (user: string, points: number) => pg.query("insert into game_runs (id,user_id,game,seed,day,finished_at,score,points) values ($1,$2,'garden',1,$3::date,$3::date,$4,$4)", [`${user}-old`, user, last, points]);
  await add("u1", 90);
  await add("u2", 50);
  assert.equal((await readArena(runner(pg), "u1")).prize, null);
  await add("u3", 20);
  assert.deepEqual((await readArena(runner(pg), "u1")).prize, { place: 1, amount: 300 });
  const after = await tx((sql) => claimLeague(sql, "u1"));
  assert.equal(after.balance, 400);
  assert.equal(after.prize, null);
  await assert.rejects(() => tx((sql) => claimLeague(sql, "u1")), /уже забран/);
  await pg.exec("insert into members values ('u2', now())");
  assert.equal((await readArena(runner(pg), "u3")).prize, null, "a banned player does not count");
});

test("every daily game can be played through", () => {
  for (const game of ["snake", "tiles", "blocks", "garden"] satisfies DailyGame[]) assert.ok(playOut(game, 9).log.length > 0);
});
