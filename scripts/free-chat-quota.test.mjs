import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import * as diskPath from "../src/lib/social/disk-path.ts";
import * as listCore from "../src/lib/music/list-core.ts";
import * as plan from "../src/lib/social/ai-plan.ts";
import * as chatFailure from "../src/lib/ai/chat-response-failure.ts";
import { freeQuotaTime, readFreeChatQuota } from "../src/lib/ai/free-chat-quota.ts";

function load(path, imports) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", "require", js)(module, module.exports, (name) => {
    assert.ok(Object.hasOwn(imports, name), `Unexpected import ${name}`);
    return imports[name];
  });
  return module.exports;
}

function sqlFor(db) {
  const sql = async (strings, ...values) => sql.query(
    strings.reduce((acc, part, i) => acc + (i ? "$" + i : "") + part, ""), values);
  sql.query = async (query, values) => (await db.query(query, values)).rows;
  return sql;
}

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table "user" (id text primary key);
    insert into "user" values ('member'),('premium'),('other');
    create table usage_policy (id integer primary key, daily_requests int, daily_tokens int);
    insert into usage_policy values (1, null, null);
  `);
  for (const file of ["0008_attempts.sql","0015_profile_limits.sql","0019_bank.sql","0045_wallet_pay.sql","0097_ai_plan_limits.sql","0099_chat_attempt_quota_tokens.sql","0138_higher_ai_limits.sql"]) {
    await db.exec(readFileSync("migrations/" + file, "utf8"));
  }
  const sql = sqlFor(db);
  const context = { getSql: async () => sql, withTransaction: (fn) => db.transaction(tx => fn(sqlFor(tx))) };
  const getBuilder = () => ({ middleware: getBuilder, validator: getBuilder, handler: (fn) => fn });
  const limits = load("src/lib/social/limits.ts", {
    "@tanstack/react-start": { createServerFn: getBuilder },
    "@tanstack/react-start/server": { setResponseHeader: () => {} },
    "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/db": context,
    "@/lib/social/access": { assertActive: async () => {}, assertAdmin: async () => {} },
    "@/lib/social/premium": { isPremium: async (id) => id === "premium" },
    "@/lib/social/ai-plan": plan,
  });
  const boost = load("src/lib/social/ai-boost.server.ts", {
    "@/lib/db": context,
    "@/lib/social/ai-plan": plan,
  });
  return { db, sql, limits, boost };
}

test("daily quota reset uses both rolling budgets and actual boost expiration", async (t) => {
  const { db, limits } = await fixture(t);
  await db.exec("update usage_policy set daily_requests=2, daily_tokens=30");
  const now = Date.now();
  const hour = 3_600_000;
  const iso = (time) => new Date(time).toISOString();
  for (const [owner, ok, time, tokens] of [
    ["member", true, now - 23 * hour, 15],
    ["member", true, now - 20 * hour, 15],
    ["member", true, now - 18 * hour, 20],
    ["member", true, now - 2 * hour, 5],
    ["member", false, now, 999],
    ["member", true, now - 25 * hour, 999],
    ["other", true, now - hour, 999],
  ])
    await db.query("insert into chat_attempts(id,user_id,model,kind,mode,ok,created_at,total_tokens) values ($1,$2,'test','builtin','chat',$3,$4,$5)", [
      crypto.randomUUID(), owner,
      ok,
      iso(time),
      tokens,
    ]);
  await db.query("insert into limit_boosts(id,user_id,expires_at,extra_requests,extra_tokens) values ('one','member',$1,1,3)", [iso(now + 2 * hour)]);
  assert.equal(await limits.nextFreeChatReset("member", 2, 30), now + 6 * hour);
  assert.equal(await limits.nextFreeChatReset("member", null, 30), now + 4 * hour);
  assert.equal(await limits.nextFreeChatReset("member", 2, null), now + 6 * hour);
  assert.equal(await limits.nextFreeChatReset("member", 0, null), null);
  const blocked = await limits.enforceDailyLimit("member");
  assert.equal(blocked.blocked, true);
  assert.deepEqual(blocked.freeQuota, { resetAt: now + 6 * hour });
  await db.query("insert into chat_attempts(id,user_id,model,kind,mode,ok,created_at,total_tokens) values ('p','premium','test','builtin','chat',true,$1,999)", [iso(now)]);
  const premium = await limits.enforceDailyLimit("premium");
  assert.equal(premium.blocked, true);
  assert.deepEqual(premium.freeQuota, { resetAt: now + 24 * hour, plan: "premium" });
});

test("typed free limit is separate from provider rate limits and malformed timestamps", async (t) => {
  const stream = load("src/lib/ai/stream-client.ts", {
    "./free-chat-quota": { readFreeChatQuota },
    "./chat-response-failure": chatFailure,
    "./question-like": {},
    "./search-types": {},
    "@/lib/auth/client": { getBearerToken: () => "" },
    "@/lib/social/disk-path": diskPath,
    "@/lib/music/list-core": listCore,
  });
  const body = { message: "Лимит", quota: { resetAt: Date.now() + 60_000 } };
  const request = () => stream.streamChat({}, { signal: new AbortController().signal });
  const orig = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = orig;
  });
  globalThis.fetch = async () => Response.json(body, { status: 429 });
  await assert.rejects(request(), (err) => !(err instanceof stream.FreeChatQuotaError));
  globalThis.fetch = async () =>
    Response.json(body, { status: 429, headers: { "x-vvvion-free-chat-quota": "1" } });
  await assert.rejects(
    request(),
    (err) => err instanceof stream.FreeChatQuotaError && err.quota.resetAt === body.quota.resetAt,
  );
  globalThis.fetch = async () =>
    Response.json(
      { ...body, quota: { resetAt: "bad" } },
      { status: 429, headers: { "x-vvvion-free-chat-quota": "1" } },
    );
  await assert.rejects(request(), (err) => !(err instanceof stream.FreeChatQuotaError));
  globalThis.fetch = async () => Response.json({ message: "Временный сбой", kind: "timeout" }, { status: 504, headers: { "x-vvvion-chat": "1" } });
  await assert.rejects(request(), err => err instanceof stream.ChatProviderFailure && err.kind === "timeout");
  globalThis.fetch = async () => Response.json({ message: "Нет доступа", kind: "timeout" }, { status: 403, headers: { "x-vvvion-chat": "1" } });
  await assert.rejects(request(), err => !(err instanceof stream.ChatProviderFailure) && /Нет доступа/.test(err.message));
  assert.deepEqual(freeQuotaTime(body.quota.resetAt + 3_600_000, body.quota.resetAt - 1), {
    kind: "waiting",
    hours: 1,
    minutes: 1,
  });
  assert.deepEqual(freeQuotaTime(body.quota.resetAt, body.quota.resetAt), { kind: "elapsed" });
  assert.deepEqual(freeQuotaTime(null, 0), { kind: "unknown" });
});


test("Free defaults, larger Premium budgets, actual request slots and policy overrides are enforced", async (t) => {
  const { db, limits } = await fixture(t);
  assert.deepEqual(await limits.readUsagePolicy(), { dailyRequests: 50, dailyTokens: 300_000 });
  assert.deepEqual(await limits.readEffectiveChatQuota("premium"), {
    premium: true,
    requests: { base: 250, extra: 0, used: 0, limit: 250 },
    tokens: { base: 1_800_000, extra: 0, used: 0, limit: 1_800_000 },
  });
  assert.equal((await limits.readChatUsage("premium")).freesAt, null);
  await db.exec("update usage_policy set daily_requests=1, daily_tokens=null");
  const results = await Promise.all(Array.from({length:8}, () => limits.enforceDailyLimit("member")));
  assert.equal(results.filter(result => !result.blocked).length, 1);
  assert.equal((await limits.readEffectiveChatQuota("member")).requests.used,1);
  assert.equal((await limits.readEffectiveChatQuota("premium")).requests.used,0);
  // A telemetry completion accompanying an admitted turn cannot double-count it.
  await db.exec("insert into chat_attempts(id,user_id,model,kind,mode,ok,total_tokens) values ('completed','member','test','builtin','chat',true,21), ('byok','member','test','custom','chat',true,300)");
  const quota = await limits.readEffectiveChatQuota("member");
  assert.equal(quota.requests.used,1);
  assert.equal(quota.tokens.used,21);
  const usage = await limits.readChatUsage("member");
  assert.ok(usage.freesAt > Date.now() + 23 * 3_600_000 && usage.freesAt <= Date.now() + 24 * 3_600_000 + 60_000);
  assert.equal(usage.boostUntil, null);
  assert.equal(quota.tokens.limit,null);
  // The seed path must not override one explicitly configured cap.
  await db.exec(readFileSync("migrations/0097_ai_plan_limits.sql","utf8"));
  assert.deepEqual(await limits.readUsagePolicy(), {dailyRequests:1,dailyTokens:null});
});

test("Vubles pack covers both limits, expires and has exact wallet journal/receipt under replay", async (t) => {
  const { db, limits, boost } = await fixture(t);
  await db.exec("insert into wallets(user_id,balance) values ('member',1500),('other',1000),('premium',1000)");
  const idem = "9e148c8d-1e5f-4d64-890c-58869e81f148";
  const grants = await Promise.all(Array.from({length:4}, () => boost.grantAiBoost("member",idem,1000)));
  assert.equal(grants.filter(grant => !grant.replay).length,1);
  assert.ok(await boost.hasAiBoostPurchase("member",idem));
  assert.equal((await db.query("select balance from wallets where user_id='member'")).rows[0].balance,500);
  assert.equal((await db.query("select count(*)::int as n from wallet_transfers where from_id='member'")).rows[0].n,1);
  const [ledger] = (await db.query("select amount::int, balance_after::int from wallet_ledger where user_id='member'")).rows;
  assert.deepEqual(ledger,{amount:-1000,balance_after:500});
  assert.equal((await limits.readEffectiveChatQuota("member")).requests.limit,250);
  assert.equal((await limits.readEffectiveChatQuota("member")).tokens.limit,1_300_000);
  assert.ok((await limits.readChatUsage("member")).boostUntil > Date.now());
  assert.equal((await boost.grantAiBoost("other",idem,1000)).replay,false);
  await assert.rejects(boost.grantAiBoost("member",crypto.randomUUID(),1000),/Нужно/);
  await db.exec("update limit_boosts set expires_at=now() where user_id='member'");
  assert.equal((await limits.readEffectiveChatQuota("member")).tokens.extra,0);
  await db.exec("update usage_policy set daily_requests=null,daily_tokens=null");
  await assert.rejects(boost.grantAiBoost("premium",crypto.randomUUID(),1000),/недоступен/);
  assert.equal((await db.query("select balance from wallets where user_id='premium'")).rows[0].balance,1000);
});

test("a journal write failure also rolls back the credit and coin debit", async (t) => {
  const { db, boost } = await fixture(t);
  await db.exec("insert into wallets(user_id,balance) values ('member',1000); alter table wallet_ledger add constraint unavailable_fixture check (kind <> 'shop_boost')");
  await assert.rejects(boost.grantAiBoost("member",crypto.randomUUID(),1000));
  assert.equal((await db.query("select balance from wallets where user_id='member'")).rows[0].balance,1000);
  assert.equal((await db.query("select count(*)::int as n from limit_boosts")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int as n from wallet_transfers")).rows[0].n,0);
});
