import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

function load(path, deps = {}) {
  const exports = {};
  const src = readFileSync(path, "utf8").replaceAll("import.meta.url", "'file:///synthetic'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("exports", "require", outputText)(exports, (name) => deps[name] ?? {});
  return exports;
}

function createServerFn() {
  let validate = (data) => data;
  const api = {
    middleware: () => api,
    validator: (fn) => ((validate = fn), api),
    handler: (fn) => async (data, userId = "moderator-a") => fn({ data: validate(data), context: { userId } }),
  };
  return api;
}

test("member pages surface new accounts and role mutations recheck the actor", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table "user"(id text primary key, name text, email text, image text, "createdAt" timestamp not null);
    create table "account"("userId" text, "providerId" text);
    create table "session"("userId" text);
    create table premium_grants(user_id text primary key, until_at timestamptz);
    create table wallets(user_id text primary key, balance int);
    create table account_limits(user_id text, suspended_until timestamptz);
    insert into "user" values
       ('moderator-a', 'Mod A', 'a@example.test', null, now()),
       ('moderator-b', 'Mod B', 'b@example.test', null, now());
    insert into "user"
    select 'person-' || id, 'Fixture ' || id, 'fixture-' || id || '@example.test',
      null, now() - ('1 second'::interval * (230 - id))
    from generate_series(1,230) id;
    insert into wallets values ('person-230', 42);
  `);
  for (const migration of ["0004_admin.sql", "0023_multi_admin.sql"]) {
    await db.exec(readFileSync("migrations/" + migration, "utf8"));
  }
  await db.exec("insert into members(user_id, role) values ('moderator-a','admin'), ('moderator-b','admin')");
  const sql = (client) => async (strings, ...params) => (
    await client.query(strings.reduce((query, part, i) => query + (i ? "$" + i : "") + part, ""), params)
  ).rows;
  const admin = load("src/lib/social/admin.ts", {
    "@tanstack/react-start": { createServerFn },
    "@/lib/db": { getSql: async () => sql(db), withTransaction: (fn) => db.transaction((tx) => fn(sql(tx))) },
    "@/lib/social/access": { assertAdmin: async (actor) => {
      if (!actor.startsWith("moderator-")) throw new Error("Administrator only");
    } },
    "@/lib/social/admin-members.server": load("src/lib/social/admin-members.server.ts"),
  });
  const first = await admin.listMembers({});
  assert.equal(first.hasMore, true);
  assert.equal(first.rows[2].id, "person-230");
  assert.equal(first.rows[2].balance, 42);
  assert.equal(first.viewerId, "moderator-a");
  assert.equal((await admin.listMembers({ page: 4 })).hasMore, false);
  assert.equal((await admin.listMembers({ search: "Fixture 1", filter: "admin" })).rows.length, 0);
  await assert.rejects(admin.listMembers({}, "person-1"), /Administrator only/);
  await assert.rejects(admin.grantMemberVubli({ id: "moderator-a", amount: 5, reason: "Fixture" }), /себе нельзя/);
  const results = await Promise.allSettled([
    admin.setRole({ id: "moderator-b", role: "member" }, "moderator-a"),
    admin.setRole({ id: "moderator-a", role: "member" }, "moderator-b"),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal((await db.query("select user_id from members where role = 'admin'")).rows.length, 1);
  assert.equal(admin.clearAttempts, undefined);
  assert.equal(admin.listAdminIds, undefined);
});

test("release management always requires an authenticated administrator, even in a preview", async () => {
  let caller;
  const { handleAppRelease } = load("src/lib/social/app-release.server.ts", {
    "@/lib/auth/server": { authConfigured: false, auth: { api: { getSession: async () => caller } } },
    "@/lib/social/access": { assertAdmin: async () => { throw new Error("Недостаточно прав"); } },
    "@/lib/db": { getSql: () => assert.fail("Authorization must precede storage access") },
    "@/lib/social/release-blob.server": { releaseStore: () => assert.fail("Authorization must precede storage access") },
  });
  for (const platform of ["android", "windows"]) {
    const request = new Request("https://fixture.invalid/api/app-release?platform=" + platform, { method: "POST" });
    const response = await handleAppRelease(request);
    assert.equal(response.status, 401);
  }
  caller = { user: { id: "ordinary-member" } };
  assert.equal((await handleAppRelease(new Request("https://fixture.invalid/api/app-release"))).status, 403);
});
