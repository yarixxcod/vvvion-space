import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import * as core from "../src/lib/ai/provider-care-core.ts";

const db = new PGlite();
await db.exec(`create table catalog_models(name text primary key, display_name text, base_url text, api_key text);
  create table catalog_providers(model_name text not null references catalog_models(name) on update cascade on delete cascade, slot smallint not null, base_url text not null,
    api_key text not null default '', model_id text not null default '', primary key(model_name, slot))`);
await db.exec(readFileSync("migrations/0064_model_premium_providers.sql", "utf8"));
await db.exec(readFileSync("migrations/0087_provider_generation_stats.sql", "utf8"));
await db.exec(readFileSync("migrations/0101_provider_health.sql", "utf8"));
await db.exec(readFileSync("migrations/0101_provider_health.sql", "utf8"));
const over = (client) => async (strings, ...values) =>
  (await client.query(strings.reduce((text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows;
const database = { getSql: async () => over(db), withTransaction: (run) => db.transaction((tx) => run(over(tx))) };
const createServerFn = () => {
  let validate = (value) => value;
  const chain = {
    middleware: () => chain,
    validator: (next) => ((validate = next), chain),
    handler: (run) => async (input) => run({ data: validate(input?.data), context: { userId: "root" } }),
  };
  return chain;
};
function load(path) {
  const js = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function("require", "exports", js)((id) => ({
    "@/lib/db": database, "./provider-care-core": core, "@tanstack/react-start": { createServerFn }, "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/ai/model-access": { MAX_MODEL_PROVIDERS: 10 }, "@/lib/social/access": { assertAdmin: async () => undefined },
  })[id] ?? {}, exports);
  return exports;
}
const { runProviderCare } = load("src/lib/ai/provider-care.server.ts");
const panel = load("src/lib/social/provider-care.ts");
const slots = async (model) => (await db.query("select slot, provider_id, api_key, paused_at is not null as paused from catalog_providers where model_name=$1 order by slot", [model])).rows;
const log = (id, model, hoursAgo, accepted, errors) => db.query(`insert into provider_usage_hourly(bucket,model_name,provider_id,slot,provider_host,source,requests,accepted,errors,error_counts)
  values (date_trunc('hour', now()) - make_interval(hours => $1), $2, $3, 0, 'host', 'chat', 1, $4, 1, $5::jsonb)`, [hoursAgo, model, id, accepted, JSON.stringify(errors)]);

test("dead providers are paused, removed and restorable; a model is never emptied", async () => {
  await db.exec(`insert into catalog_models values ('mix','Mix','https://dead.example','dead-key'), ('down','Down','https://x.example','x-key');
    insert into catalog_providers(model_name,slot,provider_id,base_url,api_key,model_id) values
      ('mix',0,'dead','https://dead.example/v1','dead-key','m'), ('mix',1,'sick','https://sick.example/v1','sick-key','m'), ('mix',2,'good','https://good.example/v1','good-key','m'),
      ('down',0,'x','https://x.example/v1','x-key','m'), ('down',1,'y','https://y.example/v1','y-key','m');
    update catalog_providers set health_since = now() - interval '30 days'`);
  for (let hour = 0; hour < 8 * 24; hour += 4) {
    await log("dead", "mix", hour, 0, { 401: 2 });
    await log("x", "down", hour, 0, { network: 2 });
    await log("y", "down", hour, 0, { network: 2 });
  }
  for (let hour = 0; hour < 9; hour++) await log("sick", "mix", hour, 0, { 503: 2 });
  await log("good", "mix", 1, 5, { 503: 1 });

  assert.deepEqual(await runProviderCare(), { paused: 1, resumed: 0, removed: 1 });
  assert.deepEqual(await slots("mix"), [
    { slot: 0, provider_id: "sick", api_key: "sick-key", paused: true },
    { slot: 1, provider_id: "good", api_key: "good-key", paused: false },
  ]);
  const [model] = (await db.query("select base_url, api_key from catalog_models where name='mix'")).rows;
  assert.deepEqual(model, { base_url: "https://sick.example/v1", api_key: "sick-key" });
  assert.equal((await slots("down")).filter((row) => !row.paused).length, 2, "when everything fails nothing is touched");

  const view = await panel.readProviderCare();
  assert.deepEqual(view.removed.map((row) => [row.id, row.model, row.host, row.reason]), [["dead", "Mix", "dead.example", "401"]]);
  assert.equal(JSON.stringify(view).includes("dead-key"), false, "keys stay on the server");

  await log("sick", "mix", 0, 3, {}).catch(() => db.query("update provider_usage_hourly set accepted=3 where provider_id='sick' and bucket=date_trunc('hour', now())"));
  assert.deepEqual(await runProviderCare(), { paused: 0, resumed: 1, removed: 0 });

  await panel.restoreProvider({ data: "dead" });
  assert.deepEqual((await slots("mix")).map((row) => row.provider_id), ["sick", "good", "dead"]);
  assert.equal((await slots("mix"))[2].api_key, "dead-key");
  assert.deepEqual(await runProviderCare(), { paused: 0, resumed: 0, removed: 0 }, "a restored provider starts with a clean record");
  await assert.rejects(panel.restoreProvider({ data: "nobody" }), /не найден/);
});

test("switching care off releases paused providers", async () => {
  await db.exec("update catalog_providers set paused_at = now() where provider_id = 'sick'");
  const off = await panel.saveProviderCare({ data: { enabled: false, pauseHours: 6, removeDays: 7 } });
  assert.equal(off.enabled, false);
  assert.deepEqual(off.paused, []);
  await assert.rejects(panel.saveProviderCare({ data: { enabled: true, pauseHours: 0, removeDays: 7 } }), /от 1 до 168/);
});
