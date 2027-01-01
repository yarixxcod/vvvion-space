import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, resolve) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  new Function("exports", "require", outputText)(exports, resolve);
  return exports;
}

test("an account its owner left for the chosen term is deleted after two letters, and nobody else is", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const sqlFor = (db) => {
    const sql = async (strings, ...values) => sql.query(strings.reduce((text, part, i) => text + (i ? "$" + i : "") + part, ""), values);
    sql.query = async (text, values) => (await db.query(text, values)).rows;
    return sql;
  };
  const sql = sqlFor(pg);
  const db = { getSql: async () => sql, withTransaction: (fn) => pg.transaction((txn) => fn(sqlFor(txn))) };
  for (const file of readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort()) await pg.exec(readFileSync("migrations/" + file, "utf8"));
  const gc = load("src/lib/social/circle-blob-gc.server.ts", (id) => id === "@/lib/db" ? db : require(id));
  const erasure = load("src/lib/social/member-erasure.server.ts", (id) => id === "@/lib/db" ? db : id === "./circle-blob-gc.server" ? { ...gc, retryCircleBlobGc: () => undefined } : id === "@/lib/ai/memory-store.server" ? { eraseMemoryObject: async () => undefined } : require(id));
  const core = load("src/lib/social/away-core.ts", require);
  const letters = [];
  let mailWorks = true;
  const away = load("src/lib/social/away.server.ts", (id) => id === "@/lib/db" ? db : id === "./away-core" ? core : id === "./member-erasure.server" ? erasure
    : id === "@/lib/mail/smtp.server" ? { sendMail: async (letter) => { if (!mailWorks) throw new Error("down"); letters.push([letter.to, letter.subject]); } }
    : id === "@/lib/mail/template.server" ? { noteHtml: (title, text) => title + text } : id === "./push.server" ? { pushNotice: async () => undefined } : require(id));
  await pg.exec(`insert into "user" (id, name, email, "emailVerified") values ('gone','Gone','gone@x.invalid',true),('back','Back','back@x.invalid',true),('calm','Calm','calm@x.invalid',true),('rich','Rich','rich@x.invalid',true),('boss','Boss','boss@x.invalid',true);
    insert into members (user_id, role) values ('boss','admin');`);

  assert.deepEqual(await away.readAway("gone"), { months: 0, due: null });
  await assert.rejects(away.saveAway("boss", 3), /администратора/);
  for (const id of ["gone", "back", "rich"]) { const row = await away.saveAway(id, 3); assert.equal(row.months, 3); assert.ok(Date.parse(row.due) > Date.now() + 85 * 86_400_000); }
  await sql`insert into wallets (user_id, balance, purchased) values ('rich', 10, 10) on conflict (user_id) do update set purchased = 10`;
  const day = 86_400_000, start = Date.now();
  const due = Date.parse((await away.readAway("gone")).due);
  await away.runAway(start + day);
  assert.equal(letters.length, 0);

  mailWorks = false;
  await assert.rejects(away.runAway(due - 30 * day));
  assert.equal((await sql`select warned from account_away where user_id = 'gone'`)[0].warned, null);
  mailWorks = true;
  await away.runAway(due - 29 * day);
  assert.deepEqual(letters.map(([to]) => to).sort(), ["back@x.invalid", "gone@x.invalid", "rich@x.invalid"]);
  await away.runAway(due - 28 * day);
  assert.equal(letters.length, 3);

  // One of them comes: the term starts anew and the next letter is not for them.
  await sql`insert into account_seen (user_id, seen_at) values ('back', ${new Date(due - 20 * day).toISOString()})`;
  await away.runAway(due - 7 * day);
  assert.deepEqual(letters.slice(3).map(([to]) => to).sort(), ["gone@x.invalid", "rich@x.invalid"]);
  await away.runAway(due - day);
  assert.equal((await sql`select count(*)::int as n from "user"`)[0].n, 5);

  await away.runAway(due + day);
  // Bought money is not settled: that account stays. The one without a term and the one who came stay too.
  assert.deepEqual((await sql`select id from "user" order by id`).map((row) => row.id), ["back", "boss", "calm", "rich"]);
  assert.deepEqual(letters.at(-1), ["gone@x.invalid", "VVVION — Аккаунт удалён"]);
  assert.equal((await away.saveAway("back", 0)).months, 0);
  assert.equal((await sql`select count(*)::int as n from account_away where user_id = 'back'`)[0].n, 0);
});
