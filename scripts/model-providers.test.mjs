import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
function load(path, require) {
  const e = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(e, require);
  return e;
}
const policy = load("src/lib/ai/model-access.ts", () => ({}));
const reasoning = load("src/lib/ai/reasoning.ts", () => ({}));
function serverFn() {
  let validate = (x) => x;
  const api = {
    middleware: () => api,
    validator: (fn) => ((validate = fn), api),
    handler: (fn) => async (data) => fn({ data: validate(data), context: { userId: "admin" } }),
  };
  return api;
}
async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    `create table catalog_models(name text primary key,display_name text,icon text default '',system_prompt text default '',base_url text,api_key text,created_at timestamptz default now(),api_enabled boolean not null default true);create table tts_models(name text primary key,display_name text,base_url text,api_key text,voice text,created_at timestamptz default now());create table catalog_providers(model_name text references catalog_models(name) on update cascade on delete cascade,slot smallint check(slot>=0 and slot<4),base_url text,api_key text default '',model_id text default '',primary key(model_name,slot));insert into catalog_models(name,api_key) values('Existing','keep-key');insert into catalog_providers values('Existing',0,'https://keep.example','keep-key','old');`,
  );
  await db.exec(readFileSync("migrations/0064_model_premium_providers.sql", "utf8"));
  await db.exec(readFileSync("migrations/0095_forge_model_access.sql", "utf8"));
  await db.exec('create table "user"(id text primary key, name text)');
  for (const file of ["0008_attempts.sql", "0015_profile_limits.sql", "0078_ai_telemetry_privacy.sql", "0087_provider_generation_stats.sql", "0101_provider_health.sql"]) {
    await db.exec(readFileSync(`migrations/${file}`, "utf8"));
  }
  const pendingAnalytics = [];
  const usageMath = load("src/lib/ai/provider-usage.ts", () => ({}));
  const observer = load("src/lib/ai/provider-usage-observer.ts", () => usageMath);
  const pricing = load("src/lib/ai/provider-pricing.ts");
  const tagged = (client) => async (strings, ...values) =>
    (await client.query(strings.reduce((s, p, i) => s + (i ? "$" + i : "") + p, ""), values)).rows;
  const sql = tagged(db);
  sql.query = async (text, values) => (await db.query(text, values)).rows;
  const admin = load("src/lib/social/admin.ts", (id) =>
    id === "@tanstack/react-start"
      ? { createServerFn: serverFn }
      : id.includes("/db")
        ? { getSql: async () => sql, withTransaction: (fn) => db.transaction((tx) => fn(tagged(tx))) }
        : id.includes("provider-usage")
          ? usageMath
          : id.includes("model-access")
          ? policy
          : id.includes("/reasoning")
          ? reasoning
          : id.includes("/access")
            ? { assertAdmin: async () => {} }
            : id.includes("seal/secrets") ? { lockSecret: (text) => text } : {},
  );
  const measured = load("src/lib/ai/provider-usage.server.ts", (id) =>
    id.endsWith("/db") ? { getSql: async () => sql }
      : id.endsWith("provider-usage-observer") ? observer
      : id.endsWith("provider-usage") ? usageMath
      : id.endsWith("provider-pricing") ? pricing
      : { waitUntil: (p) => pendingAnalytics.push(p) },
  );
  return { db, sql, admin, measured, flushAnalytics: () => Promise.all(pendingAnalytics.splice(0)) };
}
test("migration preserves old config, defaults all models to free and permits slot 9 but not 10", async (t) => {
  const { db } = await fixture(t);
  const row = (
    await db.query(
      "select m.premium_only,p.api_key,p.provider_id from catalog_models m join catalog_providers p on p.model_name=m.name",
    )
  ).rows[0];
  assert.equal(row.premium_only, false);
  assert.equal(row.api_key, "keep-key");
  assert.match(row.provider_id, /^[0-9a-f-]{36}$/);
  await db.exec(
    "insert into catalog_providers(model_name,slot,base_url) values('Existing',9,'https://nine.example')",
  );
  await assert.rejects(
    db.exec(
      "insert into catalog_providers(model_name,slot,base_url) values('Existing',10,'https://ten.example')",
    ),
  );
  await db.exec(readFileSync("migrations/0064_model_premium_providers.sql", "utf8"));
});
test("admin saves ten providers and Premium, preserving IDs across edits and reordering", async (t) => {
  const { admin, db } = await fixture(t);
  const input = {
    name: "DeepSeek",
    displayName: "DeepSeek",
    premiumOnly: true,
    providers: Array.from({ length: 10 }, (_, i) => ({
      baseUrl: `https://p${i}.example/v1`,
      apiKey: `key-${i}`,
      model: `ds-${i}`,
    })),
  };
  const rows = await admin.saveModel(input);
  const model = rows.find((m) => m.name === "DeepSeek");
  assert.equal(model.providers.length, 10);
  assert.equal(model.premiumOnly, true);
  assert.equal(new Set(model.providers.map((p) => p.id)).size, 10);
  assert.ok(model.providers.every((provider) => provider.hasKey && !("apiKey" in provider)));
  assert.equal(JSON.stringify(await admin.listAdminModels()).includes("keep-key"), false);
  const first = model.providers[0].id;
  const changed = await admin.saveModel({
    ...input,
    previousName: "DeepSeek",
    providers: [...model.providers].reverse(),
  });
  assert.equal(changed.find((m) => m.name === "DeepSeek").providers[9].id, first);
  assert.equal(
    (await db.query("select api_key from catalog_models where name='DeepSeek'")).rows[0].api_key,
    "key-9",
  );
  await assert.rejects(
    admin.saveModel({
      ...input,
      previousName: "DeepSeek",
      providers: [...input.providers, input.providers[0]],
    }),
    /десяти/,
  );
});
test("Premium policy rejects both guests and expired subscriptions", () => {
  assert.equal(policy.premiumModelAllowed(true, false), false);
  assert.equal(policy.premiumModelAllowed(true, true), true);
  assert.equal(policy.premiumModelAllowed(false, false), true);
});
test("real outgoing attempts, retries and failures are counted without credentials or prompts", async (t) => {
  const { measured: usage, db, flushAnalytics } = await fixture(t);
  const headers = new Headers({ authorization: "Bearer DO-NOT-STORE" });
  usage.tagProvider(headers, {
    model: "Existing",
    id: "stable",
    slot: 9,
    host: "api.example",
    upstream: "ds",
    source: "api",
  });
  await usage.measuredProviderFetch(headers, async () => new Response("ok"));
  await usage.measuredProviderFetch(headers, async () => new Response("bad", { status: 503 }));
  await assert.rejects(
    usage.measuredProviderFetch(headers, async () => {
      throw Error("network");
    }),
  );
  await flushAnalytics();
  const row = (await db.query("select * from provider_usage_hourly")).rows[0];
  assert.equal(Number(row.requests), 3);
  assert.equal(Number(row.accepted), 1);
  assert.equal(Number(row.errors), 2);
  assert.equal(Number(row.headers_measured), 1);
  assert.equal(Number(row.failure_measured), 2);
  assert.equal(JSON.stringify(row).includes("DO-NOT-STORE"), false);
});
test("reports actual cached token coverage and latency buckets in admin only", async (t) => {
  const { measured, db, flushAnalytics, admin } = await fixture(t);
  const headers = new Headers();
  const [current] = (await db.query("select provider_id from catalog_providers where model_name='Existing'")).rows;
  measured.tagProvider(headers, { model: "Existing", id: current.provider_id, slot: 0, host: "keep.example", upstream: "old", source: "chat" });
  const res = await measured.measuredProviderFetch(headers, async () => Response.json({
    choices: [{ message: { content: "not retained" } }],
    usage: { prompt_tokens: 20, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 0 } },
  }));
  await res.json();
  const res2 = await measured.measuredProviderFetch(headers, async () => Response.json({
    usage: { prompt_tokens: 20, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 5 } },
  }));
  await res2.json();
  await flushAnalytics();
  const [row] = (await admin.chatStats()).providers;
  assert.equal(row.cachedPromptTokens, 5);
  assert.equal(row.cacheReported, 2);
  assert.equal(row.reportedUsage, 2);
  assert.equal(row.pricedUsage, 0);
  assert.equal(row.p50HeadersMs, 250);
  assert.equal(row.p95FailureMs, null);
  assert.equal(JSON.stringify((await db.query("select * from provider_usage_hourly")).rows[0]).includes("not retained"), false);
});

test("retiring or editing a provider only changes the cards, never historical totals", async (t) => {
  const { db, admin } = await fixture(t);
  const [current] = (await db.query("select provider_id from catalog_providers where model_name='Existing'")).rows;
  await db.exec(`
    insert into catalog_models (name,display_name,base_url,api_key) values
      ('Retired', 'Removed model', 'https://removed.example', 'fixture-key'),
      ('Legacy', 'Legacy still configured', 'https://legacy.example', 'legacy-key'),
      ('No key', 'Unusable model', 'https://unusable.example', '');
    insert into catalog_providers (model_name,slot,provider_id,base_url,api_key,model_id)
      values ('Retired',0,'retired-id','https://removed.example','fixture-key','retired'),
             ('No key',0,'no-key-id','https://unusable.example','','unusable');
    insert into chat_attempts (id,model,kind,mode,ok,total_tokens) values
      ('a','old','builtin','chat',true,30),
      ('b','Retired','builtin','chat',true,90),
      ('c','Existing','builtin','chat',true,20),
      ('d','Legacy','builtin','chat',true,30);
  `);
  const usage = async (model, id, host, upstream, n, estimatedCostUsd, daysAgo = 0) => {
    await db.query(`insert into provider_usage_hourly
      (bucket,model_name,provider_id,slot,provider_host,upstream_model,source,
       requests,accepted,errors,elapsed_ms,headers_measured,headers_le_1000,headers_le_3000,
       headers_le_10000,headers_le_30000,reported_usage,prompt_tokens,completion_tokens,cache_reported,cached_prompt_tokens,priced_usage,estimated_cost_usd)
      values (now()-($7::int*interval '1 day'),$1,$2,0,$3,$4,'chat',
        2,1,1,1800,1,1,1,1,1,1,$5,10,1,2,1,$6)`, [model,id,host,upstream,n,estimatedCostUsd,daysAgo]);
  };
  await usage("Existing", current.provider_id, "keep.example", "old", 20, "0.15");
  await usage("Existing", current.provider_id, "inactive.example", "old", 10, "0.10");
  await usage("Existing", current.provider_id, "keep.example", "obsolete-model-id", 10, "0.10");
  await usage("Retired", "retired-id", "removed.example", "retired", 80, "0.3");
  await usage("Legacy", "legacy:Legacy:0", "legacy.example", "Legacy", 20, "0.20");
  await usage("No key", "no-key-id", "unusable.example", "unusable", 15, "0.25");
  await usage("Existing", current.provider_id, "keep.example", "old", 400, "4.00", 15);
  const before = await admin.chatStats();
  assert.equal(before.tokens, 170);
  assert.deepEqual(before.providers.map(x => x.id).sort(), [current.provider_id, "retired-id", "legacy:Legacy:0"].sort());
  await db.exec(`delete from catalog_models where name='Retired';
    update catalog_models set name='New alias',display_name='Renamed model' where name='Existing';
    update catalog_providers set api_key='new-secret',slot=5 where model_name='New alias';`);
  const result = await admin.chatStats();
  assert.equal(result.tokens, before.tokens);
  assert.equal(result.requests, before.requests);
  assert.deepEqual(result.days, before.days);
  assert.equal(result.models.reduce((n,m) => n+m.tokens,0), before.tokens);
  assert.deepEqual(result.providerTotals, before.providerTotals);
  assert.equal(result.providerTotals.requests, 12);
  assert.equal(result.providerTotals.promptTokens, 155);
  assert.equal(result.providerTotals.completionTokens, 60);
  assert.equal(result.providerTotals.estimatedCostUsd, 1.1);
  assert.deepEqual(result.providers.map(x => x.id).sort(), [current.provider_id, "legacy:Legacy:0"].sort());
  const active = result.providers.find(x => x.id === current.provider_id);
  assert.equal(active.model, "Renamed model");
  assert.equal(active.slot, 5);
  assert.equal(active.upstream, "old");
  assert.equal(active.p50HeadersMs, 1000);
  assert.equal(active.estimatedCostUsd, 0.15);
  assert.equal((await db.query("select count(*)::int as n from provider_usage_hourly")).rows[0].n, 7);
});

test("the tenth provider is reached, in priority order, and each attempt is attributed", async (t) => {
  const { measured: usage, db, flushAnalytics } = await fixture(t);
  const { createProviderRouter } = load("src/lib/ai/provider-router.ts", (id) => load(`src/lib/ai/${id.slice(2)}`, () => ({})));
  const calls = [];
  const targets = Array.from({ length: 10 }, (_, slot) => {
    const headers = new Headers();
    usage.tagProvider(headers, {
      model: "DeepSeek",
      id: `provider-${slot}`,
      slot,
      host: `p${slot}.example`,
      upstream: `ds-${slot}`,
      source: "chat",
    });
    return {
      url: `https://p${slot}.example/v1/chat/completions`,
      headers,
      model: `ds-${slot}`,
      secret: "unused",
    };
  });
  const router = createProviderRouter(
    targets,
    async (url, headers, payload) => {
      calls.push(payload.model);
      const response = await usage.measuredProviderFetch(headers, async () =>
        payload.model === "ds-9"
          ? Response.json({ choices: [{ message: { content: "Tenth provider" } }] })
          : new Response("bad key", { status: 401 }),
      );
      return { failed: !response.ok, response };
    },
    new AbortController().signal,
  );
  const result = await router.send({
    model: "DeepSeek",
    messages: [{ role: "user", content: "Hi" }],
    stream: false,
  });
  assert.equal(result.failed, false);
  assert.equal(calls.length, 10);
  assert.deepEqual(
    calls,
    Array.from({ length: 10 }, (_, i) => `ds-${i}`),
  );
  await flushAnalytics();
  const rows = (
    await db.query(
      "select sum(requests) as n,sum(errors) as errors,sum(accepted) as accepted from provider_usage_hourly",
    )
  ).rows[0];
  assert.equal(Number(rows.n), 10);
  assert.equal(Number(rows.errors), 9);
  assert.equal(Number(rows.accepted), 1);
});
test("server entitlement rejects direct calls without an active subscription", async (t) => {
  const { sql, db } = await fixture(t);
  await db.exec("update catalog_models set premium_only=true where name='Existing'");
  let actor = null;
  const paid = new Set(["subscriber"]);
  const wrapped = async (strings, ...values) =>
    strings.join("").includes("ensure_member")
      ? [{ out_role: "member", is_banned: values[0] === "banned" }]
      : strings.join("").includes("account_limits")
        ? values[0] === "paused" ? [{ until: "2099-01-01" }] : []
        : sql(strings, ...values);
  const access = load("src/lib/social/access.ts", (id) =>
    id === "@tanstack/react-start"
      ? { createServerOnlyFn: (fn) => fn }
      : id === "@/lib/db"
        ? { getSql: async () => wrapped }
        : id.includes("verify.server")
          ? { getSessionUser: async () => actor }
          : id.includes("/premium")
            ? { isPremium: async (id) => paid.has(id) }
            : id.includes("model-access")
              ? policy
              : {},
  );
  await assert.rejects(access.assertBuiltinChat("Existing"), /Premium/);
  actor = { id: "member" };
  await assert.rejects(access.assertBuiltinChat("Existing"), /Premium/);
  actor = { id: "paused" };
  await assert.rejects(access.assertBuiltinChat("Existing"), /временно ограничен/);
  actor = { id: "subscriber" };
  await access.assertBuiltinChat("Existing");
  paid.clear();
  await assert.rejects(access.assertBuiltinChat("Existing"), /Premium/);
  actor = { id: "banned" };
  await assert.rejects(access.assertBuiltinChat("Existing"), /заблокирован/);
  await db.exec("update catalog_models set premium_only=false where name='Existing'");
  actor = null;
  await access.assertBuiltinChat("Existing");
});

test("internal models persist providers but cannot be published through the chat catalogue",async(t)=>{const {admin,sql}=await fixture(t);await admin.saveModel({name:"service:embedding:test",displayName:"Embedding",providers:[{baseUrl:"https://embed.example/v1",apiKey:"test-key",model:"text-embedding-3-small"}]});const rows=await sql`select api_enabled from catalog_models where name='service:embedding:test'`;assert.equal(rows[0].api_enabled,false);assert.equal((await admin.listModels()).some(m=>m.name.startsWith('service:')),false);});

test("catalog shows reasoning capability of the first usable provider without exposing it", async (t) => {
  const { admin, sql } = await fixture(t);
  await sql`update catalog_providers set model_id = 'openai/gpt-oss-120b' where model_name = 'Existing'`;
  const [first] = await admin.listModels();
  assert.deepEqual(first.reasoning, { kind: "always", levels: ["low", "medium", "high"] });
  assert.equal(JSON.stringify(first).includes("keep-key"), false);
  assert.equal(JSON.stringify(first).includes("openai/gpt-oss"), false);
});

test("the popularity badge follows recent successful usage, aliases and the visible catalog", async (t) => {
  const { admin, sql } = await fixture(t);
  await sql.query(`insert into catalog_models (name, display_name, api_key) values
    ('alpha', 'Alpha', 'fixture'), ('beta', 'Beta', 'fixture'), ('gamma', 'Gamma', 'fixture'),
    ('service:internal', 'Internal', 'fixture')`);
  await sql.query(`insert into chat_attempts (id, model, kind, mode, ok, total_tokens, created_at)
    select gen_random_uuid()::text, v.* from (values
    ('old', 'builtin', 'chat', true, 10, now()), ('Existing', 'builtin', 'web', true, 10, now()),
    ('alpha', 'builtin', 'chat', true, 50, now()), ('beta', 'builtin', 'chat', true, 30, now()),
    ('service:internal', 'builtin', 'chat', true, 500, now()),
    ('gamma', 'builtin', 'chat', false, 550, now()), ('gamma', 'custom', 'chat', true, 200, now()),
    ('gamma', 'builtin', 'chat', true, 700, now() - interval '20 days')) v`);
  const current = await admin.listModels();
  assert.deepEqual(current.filter((m) => m.popular).map((m) => m.name).sort(), ["Existing", "alpha", "beta"]);
  assert.equal(current.find((m) => m.name === "gamma").popular, false);
});

test("first attempts rotate evenly and each request retains all fallback targets", () => {
  const { rotateChatTargets } = load("src/lib/ai/provider-router.ts", (id) => load(`src/lib/ai/${id.slice(2)}`, () => ({})));
  const slots = Array.from({ length: 10 }, (_, slot) => slot);
  const counts = Array(10).fill(0);
  for (let turn = 0; turn < 100; turn++) {
    const order = rotateChatTargets("test", slots);
    counts[order[0]]++;
    assert.equal(new Set(order).size, 10);
  }
  assert.deepEqual(counts, Array(10).fill(10));
});

test("model writes are atomic and preserve credentials only for the saved origin", async (t) => {
  const { admin, sql } = await fixture(t);
  const [model] = await admin.listAdminModels();
  const [provider] = model.providers;
  const form = { name: model.name, previousName: model.name, displayName: "Changed", providers: [provider] };
  await assert.rejects(admin.saveModel({
    ...form, providers: [{ ...provider, baseUrl: "https://replacement.example/v1" }],
  }), /введите новый ключ/);
  const [unchanged] = await sql`select display_name from catalog_models where name = ${model.name}`;
  assert.equal(unchanged.display_name, null);
  await assert.rejects(admin.saveModel({
    name: "Unconfigured", providers: [{ baseUrl: "https://no-key.example/v1" }],
  }), /требуется ключ/);
  assert.equal((await sql`select name from catalog_models where name = 'Unconfigured'`).length, 0);
  const renamed = await admin.saveModel({ ...form, name: "service:internal:existing" });
  const service = renamed.find((row) => row.name === "service:internal:existing");
  assert.equal(service.providers[0].hasKey, true);
  assert.equal((await sql`select api_enabled from catalog_models where name = ${service.name}`)[0].api_enabled, false);
  await admin.saveModel({ ...form, name: "Existing", previousName: service.name, providers: service.providers });
  const [chat] = await sql`select api_enabled, api_key from catalog_models where name = 'Existing'`;
  assert.equal(chat.api_enabled, true);
  assert.equal(chat.api_key, "keep-key");
  await sql`update catalog_models set api_enabled = false where name = 'Existing'`;
  await admin.saveModel(form);
  assert.equal((await sql`select api_enabled from catalog_models where name = 'Existing'`)[0].api_enabled, false);
});

test("when removing speech models, at least one stays configured", async (t) => {
  const { admin, sql } = await fixture(t);
  await sql`insert into tts_models (name, api_key) values ('speech-one', 'fixture'), ('speech-two', 'fixture')`;
  await admin.removeTtsModel("speech-one");
  await assert.rejects(admin.removeTtsModel("speech-two"), /Последнюю модель голоса/);
  assert.deepEqual(await sql`select name from tts_models`, [{ name: "speech-two" }]);
});

test("admin reports counted status codes, legacy gaps and arithmetic mean streaming rate", async (t) => {
  const { measured, db, flushAnalytics, admin } = await fixture(t);
  const [current] = (await db.query("select provider_id from catalog_providers where model_name='Existing'")).rows;
  const headers = new Headers({ authorization: "Bearer fixture-secret" });
  measured.tagProvider(headers, { model: "Existing", id: current.provider_id, slot: 0, host: "keep.example", upstream: "old", source: "chat" });
  await Promise.all([403, 403, 529].map((status) =>
    measured.measuredProviderFetch(headers, async () => new Response("private upstream error", { status }))));
  const fail = await measured.measuredProviderFetch(headers, async () => new Response(
    'data: {"error":{"code":"529","message":"sensitive upstream text"}}\n\ndata: [DONE]\n\n',
    { headers: { "content-type": "text/event-stream" } },
  ));
  await fail.text();
  await flushAnalytics();
  await db.exec(`update provider_usage_hourly set errors=errors+1, generation_samples=2, generation_rate_sum=34;
    insert into catalog_providers(model_name,slot,provider_id,base_url,api_key,model_id)
      values('Existing',1,'second','https://second.example','test','other');
    insert into provider_usage_hourly
      (bucket,model_name,provider_id,slot,provider_host,upstream_model,source,generation_samples,generation_rate_sum)
      values(now(),'Existing','second',1,'second.example','other','api',1,56);`);
  const stats = await admin.chatStats();
  const row = stats.providers.find(p => p.id === current.provider_id);
  assert.equal(row.errors, 5);
  assert.deepEqual(row.errorCounts, [{ code: "403", count: 2 }, { code: "529", count: 2 }, { code: "unknown", count: 1 }]);
  assert.equal(row.tokensPerSecond, 17);
  assert.deepEqual(stats.modelSpeeds, [{ id: "Existing", model: "Existing", tokensPerSecond: 30, samples: 3 }]);
  assert.doesNotMatch(JSON.stringify(stats), /fixture-secret|sensitive upstream text|private upstream error/);
});
