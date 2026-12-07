import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

function load(path, imports = {}) {
  const exports = {};
  new Function("exports", "require", ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, (id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
    return imports[id];
  });
  return exports;
}

const name = load("src/lib/ai/assistant-name.ts");

test("names are bounded, normalized, and cannot inject a new line or change text direction", () => {
  assert.equal(name.cleanAssistantName(" Алия\r\n\u202e Джарвис  "), "Алия Джарвис");
  assert.equal(name.cleanAssistantName("e\u0301"), "é");
  assert.equal(name.cleanAssistantName("🤖".repeat(36)), "🤖".repeat(32));
  assert.equal(name.cleanAssistantName("\u0000 \u2067"), "");
  assert.equal(name.cleanAssistantName("x".repeat(31) + " b"), "x".repeat(31));
  assert.equal(name.shownAssistantName("Алия", "Persona", "vvvion.space"), "Алия");
  assert.equal(name.shownAssistantName(null, "Persona", "vvvion.space"), "Persona");
  assert.equal(name.shownAssistantName(null, undefined, "vvvion.space"), "vvvion.space");
});

test("saved names persist across readers, remain isolated, reset independently and cascade on account removal", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create table "user" (id text primary key);
    insert into "user" values ('one'), ('two'), ('dev-user');`);
  const migration = readFileSync("migrations/0081_assistant_names.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
  const sql = async (strings, ...values) =>
    (await db.query(strings.reduce((s, part, i) => s + (i ? "$" + i : "") + part, ""), values)).rows;
  const connect = () => load("src/lib/ai/assistant-name.server.ts", { "./assistant-name": name, "@/lib/db": { getSql: async () => sql } });
  const a = connect(), b = connect();
  assert.equal(await a.readAssistantName("one", "one"), null);
  assert.equal(await a.writeAssistantName("one", "one", "  Алия  "), "Алия");
  assert.equal(await b.readAssistantName("one", "one"), "Алия");
  assert.equal(await b.readAssistantName("two", "two"), null);
  assert.equal(await b.writeAssistantName("two", "two", "Jarvis"), "Jarvis");
  await assert.rejects(a.readAssistantName("one", "two"), /Session changed/);
  await assert.rejects(a.writeAssistantName("two", "one", "stale form"), /Session changed/);
  await assert.rejects(a.writeAssistantName("dev-user", "dev-user", "shared fallback"), /Session changed/);
  assert.equal(await a.writeAssistantName("one", "one", "Көмекші"), "Көмекші");
  assert.equal(await b.readAssistantName("one", "one"), "Көмекші");
  assert.equal(await a.writeAssistantName("one", "one", "  "), null);
  assert.equal(await b.readAssistantName("one", "one"), null);
  assert.equal(await a.readAssistantName("two", "two"), "Jarvis");
  await db.exec(`delete from "user" where id = 'two'`);
  assert.equal(await b.readAssistantName("two", "two"), null);
});
