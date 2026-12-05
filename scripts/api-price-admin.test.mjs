import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(
    readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  );
  const exports = {};
  new Function("require", "exports", outputText)((id) => {
    assert.ok(id in deps, `Unmocked module ${id}`);
    return deps[id];
  }, exports);
  return exports;
}
const settings = load("lib/api/settings.ts");

function depsFor(db) {
  return {
    "@tanstack/react-start": {
      createServerFn: () => ({
        middleware() {
          return this;
        },
        validator(validator) {
          this.validate = validator;
          return this;
        },
        handler(handler) {
          return async (data, userId = "test-admin") =>
            handler({
              context: { userId },
              data: this.validate ? this.validate(data) : data,
            });
        },
      }),
    },
    "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/db": {
      getSql:
        async () =>
        async (parts, ...values) =>
          (
            await db.query(
              parts.reduce(
                (sql, part, idx) => sql + part + (idx < values.length ? `$${idx + 1}` : ""),
                "",
              ),
              values,
            )
          ).rows,
    },
    "@/lib/social/access": {
      async assertAdmin(id) {
        if (id !== "test-admin") throw new Error("Administrator required");
      },
    },
    "@/lib/social/premium": {},
    "@/lib/api/settings": settings,
    "@/lib/api/settings.server": { readApiSettings: async () => settings.API_SETTING_DEFAULTS },
    "@/lib/social/persona-free": {},
  };
}

test("API admin selects a real account and returns active-key counts, never credentials", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table "user" (id text primary key, name text, email text);
      create table catalog_models (name text, display_name text, api_enabled boolean);
      create table image_models (name text, display_name text, api_enabled boolean);
      insert into "user" values ('alice','Alice Example','alice@example.test'), ('bob','Bob Example','bob@example.test');
    `);
    await db.exec(
      readFileSync(new URL("../migrations/0057_api_service.sql", import.meta.url), "utf8"),
    );
    await db.exec(`
      insert into api_keys (id,user_id,name,key_hash,prefix,last4,revoked_at) values
      ('k1','alice','test','ignored-hash-1','stub','1111',null),
      ('k2','alice','test','ignored-hash-2','stub','2222',now()),
      ('k3','bob','test','ignored-hash-3','stub','3333',null);
      insert into api_usage (key_id,user_id,endpoint,model) values
      ('k1','alice','chat','chat-test'), ('k9','departed','chat','chat-test');
    `);
    const { getApiAdmin, searchApiAccounts } = load("lib/api/desk.ts", depsFor(db));
    assert.deepEqual(await searchApiAccounts({ query: "ALICE@EXAMPLE.TEST" }), [
      {
        userId: "alice",
        name: "Alice Example",
        email: "alice@example.test",
        activeKeys: 1,
      },
    ]);
    assert.deepEqual(
      (await searchApiAccounts({ query: "example" })).map((row) => row.userId),
      ["alice", "bob"],
    );
    await assert.rejects(searchApiAccounts({ query: "Alice" }, "member"), /Administrator required/);
    const desk = await getApiAdmin();
    assert.deepEqual(desk.stats.top, [
      { userId: "alice", name: "Alice Example", email: "alice@example.test", requests: 1 },
      { userId: "departed", name: null, email: null, requests: 1 },
    ]);
  } finally {
    await db.close();
  }
});

test("empty required API limits reset to safe defaults; empty daily cap remains unlimited", () => {
  const next = settings.settingsInput({ perMinute: "", maxOutputTokens: "", dailyTokens: "" });
  assert.equal(next.perMinute, 30);
  assert.equal(next.maxOutputTokens, 4096);
  assert.equal(next.dailyTokens, null);
});

test("clearing a gift title creates a hidden draft, and standard price does not remove a product", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table shop_prices (sku text primary key, title text, note text, section text, price int, enabled boolean, updated_at timestamptz);
      insert into shop_prices values ('gift:rose','Роза','','gifts',100,true,now()), ('premium','Premium','','subs',100,true,now());
    `);
    const { saveShopPrice, priceOf } = load("lib/social/prices.ts", depsFor(db));
    const gift = async (fields) =>
      (await saveShopPrice({ sku: "gift:rose", price: 100, ...fields })).find(
        (row) => row.sku === "gift:rose",
      );
    const draft = await gift({ title: " " });
    assert.equal(draft.title, "");
    assert.equal(draft.enabled, false);
    assert.equal((await gift({ enabled: true })).enabled, false);
    assert.equal((await gift({ title: "Роза", enabled: true })).enabled, true);
    await saveShopPrice({ sku: "premium", price: 100, enabled: false });
    assert.equal(await priceOf("premium", 200), 200);
  } finally {
    await db.close();
  }
});
