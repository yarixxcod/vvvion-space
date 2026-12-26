import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, resolve) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  new Function("exports", "require", outputText)(exports, resolve);
  return exports;
}

test("published legal revisions are safe, Agent inboxes are scoped, and deletion preserves another member", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  function sqlFor(db) {
    const sql = async (strings, ...values) =>
      sql.query(strings.reduce((text, part, i) => text + (i ? "$" + i : "") + part, ""), values);
    sql.query = async (text, values) => (await db.query(text, values)).rows;
    return sql;
  }
  const sql = sqlFor(pg);
  const dbModule = { getSql: async () => sql, withTransaction: (fn) => pg.transaction((txn) => fn(sqlFor(txn))) };
  const defaults = load("src/lib/legal/defaults.server.ts", require);
  const docs = load("src/lib/legal/documents.server.ts", (id) =>
    id === "@/lib/db" ? dbModule : id === "./defaults.server" ? defaults : require(id));
  const agent = load("src/lib/social/circle-agent.server.ts", (id) => id === "@/lib/db" ? dbModule : require(id));
  let caller = "alice";
  const agentApi = load("src/lib/social/circle-agent.ts", (id) => {
    if (id === "@/lib/db") return dbModule;
    if (id === "./circle-agent.server") return agent;
    if (id === "@/lib/auth/middleware") return {};
    if (id === "./access") return {
      assertActive: async () => {},
      assertAdmin: async (id) => { if (id !== "admin") throw new Error("Access denied"); },
    };
    if (id === "@tanstack/react-start/server") return { setResponseHeader: () => {} };
    if (id === "@tanstack/react-start") return {
      createServerOnlyFn: (fn) => fn,
      createServerFn: () => {
        let validate = (data) => data;
        const api = {
          middleware: () => api,
          validator: (fn) => { validate = fn; return api; },
          handler: (fn) => (data) => fn({ context: { userId: caller }, data: validate(data) }),
        };
        return api;
      },
    };
    return require(id);
  });
  const circleGc = load("src/lib/social/circle-blob-gc.server.ts", (id) => id === "@/lib/db" ? dbModule : require(id));
  let erasureBlocked = false;
  const erasure = load("src/lib/social/member-erasure.server.ts", (id) => {
    if (id === "@/lib/db") return dbModule;
    if (id === "./circle-blob-gc.server") return { ...circleGc, retryCircleBlobGc: () => undefined };
    if (id === "@/lib/ai/memory-store.server") return { eraseMemoryObject: async () => {
      if (erasureBlocked) throw new Error("Memory unavailable");
    } };
    return require(id);
  });
  for (const file of readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync("migrations/" + file, "utf8"));
  }
  await pg.exec(`
    insert into "user" (id, name, email, "emailVerified") values
      ('alice','Alice','alice@example.invalid',true),('bob','Bob','bob@example.invalid',true),
      ('admin','Admin','admin@example.invalid',true),('agent','VVVion Agent','service@example.invalid',true);
    insert into members (user_id, role) values ('admin','admin');
    insert into rooms (id, kind, dm_key, created_by) values ('agent-dm','dm','agent|alice','alice'), ('group','group',null,'alice');
    insert into room_members (room_id,user_id) values ('agent-dm','alice'),('agent-dm','agent'),('group','alice'),('group','bob');
    insert into room_messages (id,room_id,user_id,body) values ('alice-msg','group','alice','bye'),('bob-msg','group','bob','keep');
    insert into posts (id,user_id,body) values ('alice-post','alice','bye');
    insert into posts (id,user_id,body,parent_id) values ('bob-post','bob','keep','alice-post');
  `);

  assert.equal(await docs.readLegalCopy(), null);
  await assert.rejects(docs.saveLegalCopy({ ...await docs.readLegalCopy(true), publish: true }), /квадратных скобках/);
  const version = await docs.saveLegalCopy({ privacyHtml: "<h2>Политика</h2><script>remove()</script>", termsHtml: "<p>Правила</p>", publish: true });
  assert.doesNotMatch(version.privacyHtml, /script|remove/);
  await docs.saveLegalCopy({ privacyHtml: "<p>Изменения</p>", termsHtml: "<p>Черновик</p>", publish: false });
  assert.equal((await docs.readLegalCopy()).id, version.id);

  await assert.rejects(agentApi.bindAgentAccount("agent"), /Access denied/);
  caller = "admin";
  await agentApi.bindAgentAccount("agent");
  await sql`update "user" set image = '/api/avatar/agent?v=123' where id = 'agent'`;
  caller = "alice";
  assert.deepEqual(await agentApi.readAgentProfile(), { id: "agent", image: "/api/avatar/agent?v=123" });
  caller = "admin";
  await agentApi.publishAgentAnnouncement({ title: "Объявление", body: "Всем" });
  await agent.recordAgentNotice("alice", "security", { id: "1", title: "Личное", body: "Alice" });
  await agent.recordAgentNotice("alice", "security", { id: "1", title: "Личное", body: "Alice" });
  caller = "alice";
  assert.equal((await agentApi.readAgentChat()).messages.length, 2);
  caller = "bob";
  assert.deepEqual((await agentApi.readAgentChat()).messages.map((row) => row.title), ["Объявление"]);
  await assert.rejects(agent.assertAgentRecipient("agent", sql), /служебные/);
  await assert.rejects(sql`insert into room_messages (id,room_id,user_id,body) values ('blocked','agent-dm','alice','stop')`, /read-only/);
  await assert.rejects(erasure.eraseMember("admin", "agent", "service@example.invalid"), /служебный/);
  await assert.rejects(erasure.eraseMember("admin", "alice", "wrong@example.invalid"), /Введите почту/);
  erasureBlocked = true;
  await assert.rejects(erasure.eraseMember("admin", "alice", "alice@example.invalid"), /Memory unavailable/);
  assert.equal((await sql`select id from "user" where id = 'alice'`).length, 1);
  erasureBlocked = false;
  await erasure.eraseMember("admin", "alice", "alice@example.invalid");
  assert.deepEqual(await sql`select id from "user" order by id`, [{ id: "admin" }, { id: "agent" }, { id: "bob" }]);
  assert.deepEqual(await sql`select id, parent_id from posts`, [{ id: "bob-post", parent_id: null }]);
  assert.deepEqual(await sql`select id from room_messages`, [{ id: "bob-msg" }]);
  assert.deepEqual(await sql`select recipient_id from circle_agent_messages`, [{ recipient_id: null }]);
});
