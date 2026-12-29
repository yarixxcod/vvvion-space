import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as core from "../src/lib/pay/promo-core.ts";

const pg = new PGlite();
const tagged = (db) => Object.assign(async (strings, ...values) => (await db.query(strings.reduce((text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows, { query: async (text, values) => (await db.query(text, values)).rows });
const friends = [], days = [];
const stubs = {
  "@/lib/db": { getSql: async () => tagged(pg), withTransaction: (work) => pg.transaction((tx) => work(tagged(tx))) },
  "./promo-core.ts": core,
  "@/lib/social/push.server": { allowPush: () => true },
  "@/lib/social/bank": { ensureWallet: async () => undefined, claimFriend: async (id, code) => (friends.push([id, code]), { status: "rewarded" }) },
  "@/lib/social/vpn": { giftConnectDays: async (_sql, id, count) => days.push([id, count]) },
};
const exports = {};
new Function("require", "exports", ts.transpileModule(readFileSync("src/lib/pay/promo.server.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)((id) => stubs[id] ?? assert.fail(id), exports);
const promo = exports;

test.before(async () => {
  await pg.exec(`
    create table "user" (id text primary key, "createdAt" timestamptz not null default now());
    create table wallets (user_id text primary key, balance integer not null default 0, last_grant_at timestamptz);
    create table wallet_transfers (id text primary key, from_id text, to_id text, amount integer, note text, created_at timestamptz default now());
    create table premium_grants (user_id text primary key, until_at timestamptz, source text, granted_by text, updated_at timestamptz);
    create table referral_codes (user_id text primary key, code text unique);
    insert into "user" values ('new', now()), ('old', now() - interval '30 days');
    insert into wallets (user_id, balance) values ('new', 100), ('old', 100);`);
  for (const name of ["0045_wallet_pay", "0124_promo_codes"]) await pg.exec(readFileSync(`migrations/${name}.sql`, "utf8"));
});
test.after(() => pg.close());

const draft = (code, more) => ({ code, kind: "vubli", amount: 200, title: "", maxUses: null, minRub: 0, freshOnly: false, endsAt: null, enabled: true, fresh: true, ...more });
const balance = async (id) => (await pg.query("select balance from wallets where user_id = $1", [id])).rows[0].balance;

test("vubles come at once, once for each person and no more times than allowed", async () => {
  await promo.savePromo("root", draft("ELKA200", { maxUses: 1 }));
  assert.equal((await promo.redeemCode("old", " elka200 ")).balance, 300);
  await assert.rejects(promo.redeemCode("old", "ELKA200"), /уже использовали/);
  await assert.rejects(promo.redeemCode("new", "ELKA200"));
  assert.deepEqual([await balance("old"), await balance("new")], [300, 100]);
  assert.equal((await pg.query("select count(*)::int as n from wallet_ledger where ref_type = 'promo'")).rows[0].n, 1);
});
test("two requests at the same moment give one gift", async () => {
  await promo.savePromo("root", draft("TWICE", { amount: 50 }));
  const before = await balance("new");
  const all = await Promise.allSettled([promo.redeemCode("new", "TWICE"), promo.redeemCode("new", "TWICE")]);
  assert.equal(all.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(await balance("new"), before + 50);
});
test("a per cent waits for a top-up that is big enough", async () => {
  await promo.savePromo("root", draft("PLUS30", { kind: "bonus", amount: 30, minRub: 500 }));
  await promo.redeemCode("old", "PLUS30");
  assert.equal(await promo.waitingPromo("old", 100), null);
  assert.equal((await promo.waitingPromo("old", 500)).amount, 30);
  await assert.rejects(promo.redeemCode("old", "PLUS30"), /уже включён/);
});
test("Premium and Connect are prolonged", async () => {
  await promo.savePromo("root", draft("PREM", { kind: "premium", amount: 7 }));
  await promo.savePromo("root", draft("CONN", { kind: "connect", amount: 14 }));
  await promo.redeemCode("new", "PREM"); await promo.redeemCode("new", "CONN");
  assert.equal((await pg.query("select (until_at > now() + interval '6 days') as good from premium_grants where user_id = 'new'")).rows[0].good, true);
  assert.deepEqual(days, [["new", 14]]);
});
test("an old, a switched off and a newcomers' code say no", async () => {
  await promo.savePromo("root", draft("LATE", { endsAt: Date.now() - 1000 }));
  await promo.savePromo("root", draft("OFF", { enabled: false }));
  await promo.savePromo("root", draft("FRESH", { freshOnly: true }));
  for (const code of ["LATE", "OFF", "FRESH", "NOSUCHCODE1"]) await assert.rejects(promo.redeemCode("old", code), /^Error: [А-Я]/, code);
  await promo.redeemCode("new", "FRESH");
});
test("the same field takes the code of a friend, and a used code keeps what it gives", async () => {
  assert.equal((await promo.redeemCode("new", "t6cfbw5y")).kind, "friend");
  assert.deepEqual(friends, [["new", "t6cfbw5y"]]);
  await promo.savePromo("root", draft("ELKA200", { fresh: false, amount: 90_000 }));
  assert.equal((await promo.listPromos()).find((row) => row.code === "ELKA200").amount, 200);
  await assert.rejects(promo.dropPromo("ELKA200"), /пользовались/);
});
