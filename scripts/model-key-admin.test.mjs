import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

test("explicit reveal is admin-only, no-store and scoped to one saved provider key", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table catalog_models(name text primary key, api_key text);
    create table catalog_providers(model_name text, provider_id text, api_key text);
    create table image_models(name text primary key, api_key text);
    create table tts_models(name text primary key, api_key text);
    insert into catalog_models values ('a', 'legacy_fixture'), ('b','shadowed_fixture'), ('service:moderation:abc','fallback_fixture'), ('empty','');
    insert into catalog_providers values ('b','p1','chat_fixture'), ('b','p2','unused_fixture'), ('service:moderation:abc','p1','service_fixture');
    insert into image_models values ('a','image_fixture');
    insert into tts_models values ('a','voice_fixture');
  `);
  const authMiddleware = {};
  let statements = 0;
  const headers = [];
  const imports = {
    "@tanstack/react-start": {
      createServerFn({ method }) {
        assert.equal(method, "POST");
        let validator;
        return {
          middleware(middle) {
            assert.deepEqual(middle, [authMiddleware]);
            return this;
          },
          validator(fn) {
            validator = fn;
            return this;
          },
          handler(fn) {
            return (context, data) => fn({ context, data: validator(data) });
          },
        };
      },
    },
    "@tanstack/react-start/server": { setResponseHeader: (...args) => headers.push(args) },
    "@/lib/auth/middleware": { authMiddleware },
    "@/lib/social/access": {
      assertAdmin: async (id) => {
        if (id !== "admin") throw new Error("Forbidden");
      },
    },
    "@/lib/db": {
      getSql:
        async () =>
        async (strings, ...values) => {
          statements++;
          const sql = strings.reduce(
            (value, part, index) => value + (index ? "$" + index : "") + part,
            "",
          );
          return (await db.query(sql, values)).rows;
        },
    },
  };
  const mod = { exports: {} };
  const source = readFileSync("src/lib/social/model-key-admin.ts", "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  new Function("require", "module", "exports", outputText)((id) => imports[id], mod, mod.exports);
  const reveal = (data, userId = "admin") => mod.exports.revealModelKey({ userId }, data);
  const exact = { kind: "catalog", name: "b", providerId: "p1" };
  await assert.rejects(reveal(exact, "member"), /Forbidden/);
  await assert.rejects(reveal(exact, ""), /Forbidden/);
  assert.throws(() => reveal({ ...exact, providerId: "' OR true" }), /не найден/);
  assert.equal(statements, 0, "no key lookup before validation and authorization");
  assert.deepEqual(await reveal(exact), { apiKey: "chat_fixture" });
  assert.deepEqual(await reveal({ ...exact, name: "service:moderation:abc" }), {
    apiKey: "service_fixture",
  });
  assert.deepEqual(
    await reveal({ ...exact, name: "a" }),
    { apiKey: null },
    "provider ID cannot select another model",
  );
  assert.deepEqual(
    await reveal({ ...exact, providerId: null }),
    { apiKey: null },
    "legacy key inaccessible when provider rows exist",
  );
  assert.deepEqual(await reveal({ ...exact, providerId: null, name: "a" }), {
    apiKey: "legacy_fixture",
  });
  assert.deepEqual(await reveal({ ...exact, providerId: null, name: "empty" }), { apiKey: null });
  assert.deepEqual(await reveal({ kind: "image", name: "a" }), { apiKey: "image_fixture" });
  assert.deepEqual(await reveal({ kind: "tts", name: "a" }), { apiKey: "voice_fixture" });
  assert.ok(
    headers.every(([name, value]) => name === "Cache-Control" && value === "private, no-store"),
  );
});
