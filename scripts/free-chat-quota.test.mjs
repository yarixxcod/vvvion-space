import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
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

test("daily quota reset uses both rolling budgets and actual request boost expiration", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create table usage_policy (id integer primary key, daily_requests int, daily_tokens int);
                insert into usage_policy values (1, 2, 30);
                create table chat_attempts(user_id text, ok bool, created_at timestamptz, total_tokens int);
                create table limit_boosts(user_id text, expires_at timestamptz, extra_requests int);`);
  const now = Date.now();
  const hour = 3_600_000;
  const iso = (time) => new Date(time).toISOString();
  const sql = async (strings, ...values) =>
    (
      await db.query(
        strings.reduce((s, part, i) => s + (i ? "$" + i : "") + part, ""),
        values,
      )
    ).rows;
  for (const [owner, ok, time, tokens] of [
    ["member", true, now - 23 * hour, 15],
    ["member", true, now - 20 * hour, 15],
    ["member", true, now - 18 * hour, 20],
    ["member", true, now - 2 * hour, 5],
    ["member", false, now, 999],
    ["member", true, now - 25 * hour, 999],
    ["other", true, now - hour, 999],
  ])
    await db.query("insert into chat_attempts values ($1,$2,$3,$4)", [
      owner,
      ok,
      iso(time),
      tokens,
    ]);
  await db.query("insert into limit_boosts values ('member',$1,1)", [iso(now + 2 * hour)]);
  const getBuilder = () => ({ middleware: getBuilder, validator: getBuilder, handler: (fn) => fn });
  const limits = load("src/lib/social/limits.ts", {
    "@tanstack/react-start": { createServerFn: getBuilder },
    "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/db": { getSql: async () => sql },
    "@/lib/social/access": { assertAdmin: async () => {} },
    "@/lib/social/premium": { isPremium: async (id) => id === "premium" },
  });
  assert.equal(await limits.nextFreeChatReset("member", 2, 30), now + 6 * hour);
  assert.equal(await limits.nextFreeChatReset("member", null, 30), now + 4 * hour);
  assert.equal(await limits.nextFreeChatReset("member", 2, null), now + 6 * hour);
  assert.equal(await limits.nextFreeChatReset("member", 0, null), null);
  const blocked = await limits.enforceDailyLimit("member");
  assert.equal(blocked.blocked, true);
  assert.deepEqual(blocked.freeQuota, { resetAt: now + 6 * hour });
  await db.query("insert into chat_attempts values ('premium',true,$1,999)", [iso(now)]);
  const premium = await limits.enforceDailyLimit("premium");
  assert.equal(premium.blocked, true);
  assert.equal(premium.freeQuota, undefined);
});

test("typed free limit is separate from provider rate limits and malformed timestamps", async (t) => {
  const stream = load("src/lib/ai/stream-client.ts", {
    "./free-chat-quota": { readFreeChatQuota },
    "./chat-response-failure": chatFailure,
    "./question-like": {},
    "./search-types": {},
    "@/lib/auth/client": { getBearerToken: () => "" },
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
