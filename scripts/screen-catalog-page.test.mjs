import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

function screenApi(db) {
  const serverFn = () => ({
    middleware() { return this; },
    validator(fn) { this.validate = fn; return this; },
    handler(fn) {
      const validate = this.validate ?? ((value) => value);
      return async ({ data, userId } = {}) => fn({ data: validate(data), context: { userId } });
    },
  });
  const deps = {
    "@tanstack/react-start": { createServerFn: serverFn },
    "@/lib/auth/middleware": { authMiddleware: {} },
    "@/lib/db": {
      getSql: async () => async (parts, ...values) => (await db.query(
        parts.reduce((sql, part, index) => sql + part + (index < values.length ? `$${index + 1}` : ""), ""), values,
      )).rows,
    },
    "@/lib/social/access": {
      assertActive: async (userId) => { assert.ok(userId); },
      assertAdmin: async (userId) => { if (userId !== "owner") throw new Error("Admin required"); },
    },
    "@/lib/screen/parse": {},
  };
  const load = (path) => {
    const output = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    new Function("require", "exports", output)((id) => deps[id], exports);
    return exports;
  };
  deps["@/lib/screen/screen.server"] = load("src/lib/screen/screen.server.ts");
  return load("src/lib/screen/service.ts");
}

test("screen library admin can page past 80 using stable ties and a deleted cursor", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table "user" (id text primary key);
    insert into "user" values ('owner');
    ${readFileSync("migrations/0025_screen.sql", "utf8")}
    insert into screen_videos (id, added_by, provider, external_id, embed_url, title, created_at)
    select '11111111-1111-4111-8111-' || lpad(i::text, 12, '0'),
      'owner', 'youtube', i::text, 'https://example.test/video', 'Video ' || i,
      '2026-12-05 21:00:00.123456+00'::timestamptz
    from generate_series(1, 163) i;
  `);
  const api = screenApi(db);
  const first = await api.listScreen({ userId: "member" });
  assert.equal(first.length, 80);
  assert.equal(first[0].title, "Video 163");
  const tail = first.at(-1);
  const cursor = { id: tail.id, createdAt: tail.createdAt };
  assert.match(cursor.createdAt, /\.123456/);
  await assert.rejects(api.listOlderScreen({ userId: "member", data: cursor }), /Admin required/);
  await api.removeScreenVideo({ userId: "owner", data: tail.id });

  const second = await api.listOlderScreen({ userId: "owner", data: cursor });
  assert.equal(second.hasMore, true);
  assert.equal(second.rows.length, 80);
  assert.equal(second.rows[0].title, "Video 83");
  const last = second.rows.at(-1);
  const third = await api.listOlderScreen({ userId: "owner", data: { id: last.id, createdAt: last.createdAt } });
  assert.equal(third.hasMore, false);
  assert.deepEqual(third.rows.map((row) => row.title), ["Video 3", "Video 2", "Video 1"]);
  assert.equal(new Set([...first, ...second.rows, ...third.rows].map((row) => row.id)).size, 163);
});
