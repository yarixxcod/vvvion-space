import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

test("Circle streams one batch for the room, publishes only invalidation and closes revoked subscriptions", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    create table "user"(id text primary key, name text, image text);
    create table rooms(id text primary key, kind text, updated_at timestamptz default now(), reaction_version bigint not null default 0);
    create table room_members(room_id text, user_id text, last_read_at timestamptz);
    create table members(user_id text primary key, banned_at timestamptz);
    create table account_limits(user_id text primary key, suspended_until timestamptz);
    create table room_messages(id text primary key, room_id text, user_id text, body text,
      created_at timestamptz default now(), edited_at timestamptz);
    create table room_message_likes(message_id text, user_id text, created_at timestamptz default now());
    insert into "user"(id,name,image) values ('alice','Alice','avatar'),('bob','Bob',null);
    insert into rooms(id,kind) values ('room','group');
    insert into room_members(room_id,user_id) values ('room','alice'),('room','bob');
    insert into room_messages(id,room_id,user_id,body) values ('message','room','alice','private text');
  `);

  const timers = new Map();
  let serial = 0;
  const fakeTimer = (fn, delay) => { const id = ++serial; timers.set(id, { fn, delay }); return id; };
  const clearTimer = id => timers.delete(id);
  // Let a scheduled SQL round finish without waiting on real wall-clock time.
  const tick = async () => {
    const entry = [...timers].find(([, timer]) => timer.delay === 2500);
    assert.ok(entry);
    const [id, timer] = entry;
    timers.delete(id);
    timer.fn();
    await batch;
    await new Promise(resolve => setImmediate(resolve));
  };

  let batches = 0;
  let batch;
  let user = null;
  const sql = async (strings, ...values) => {
    const query = strings.reduce((out, part, i) => out + (i ? "$" + i : "") + part, "");
    const rows = pg.query(query, values).then(result => result.rows);
    if (query.includes("concat_ws")) { batches++; batch = rows; }
    return rows;
  };
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync("src/lib/social/circle-realtime.server.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("exports", "require", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "process", outputText)(
    exports, (id) => {
      if (id === "@/lib/db") return { getSql: async () => sql };
      if (id === "./access") return { assertActive: async () => {} };
      if (id === "@/lib/auth/verify.server") return { getSessionUser: async () => user ? { id: user } : null };
      throw new Error(id);
    }, fakeTimer, clearTimer, fakeTimer, clearTimer, { env: {} },
  );
  const request = (signal) => new Request("https://example.invalid/api/circle-stream?room=room", {
    signal,
    headers: { accept: "text/event-stream", "sec-fetch-site": "same-origin" },
  });
  assert.equal((await exports.handleCircleStream(request())).status, 401);
  user = "visitor";
  assert.equal((await exports.handleCircleStream(request())).status, 404);
  user = "alice";
  const a = await exports.handleCircleStream(request());
  user = "bob";
  const b = await exports.handleCircleStream(request());
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.match(a.headers.get("cache-control"), /private.*no-store/);
  const readers = [a.body.getReader(), b.body.getReader()];
  const decoder = new TextDecoder();
  const read = async (reader) => decoder.decode((await reader.read()).value);
  for (const reader of readers) assert.match(await read(reader), /: open/);
  await tick();
  assert.equal(batches, 1);
  for (const reader of readers) assert.equal(await read(reader), "event: ready\ndata: {}\n\n");
  await pg.exec("insert into room_message_likes(message_id,user_id) values ('message','bob')");
  await tick();
  assert.equal(batches, 2);
  for (const reader of readers) assert.equal(await read(reader), "event: invalidate\ndata: {}\n\n");
  await pg.exec("update rooms set reaction_version = reaction_version + 1 where id = 'room'");
  await tick();
  for (const reader of readers) assert.equal(await read(reader), "event: invalidate\ndata: {}\n\n");
  await pg.exec("delete from room_members where user_id='bob'; update room_messages set edited_at=now() where id='message'");
  await tick();
  assert.equal((await readers[1].read()).done, true);
  assert.equal(await read(readers[0]), "event: invalidate\ndata: {}\n\n");
  await pg.exec("insert into members(user_id,banned_at) values ('alice',now())");
  await tick();
  assert.equal((await readers[0].read()).done, true);
  assert.equal(timers.size, 0);

  await pg.exec("delete from members where user_id='alice'");
  user = "alice";
  const abort = new AbortController();
  const four = await Promise.all(Array.from({ length: 4 }, (_, index) =>
    exports.handleCircleStream(request(index === 0 ? abort.signal : undefined))));
  assert.deepEqual(four.map(response => response.status), [200, 200, 200, 200]);
  assert.equal((await exports.handleCircleStream(request())).status, 503);
  abort.abort();
  const replacement = await exports.handleCircleStream(request());
  assert.equal(replacement.status, 200);
  await Promise.all(four.slice(1).concat(replacement).map(response => response.body.cancel()));
  assert.equal(timers.size, 0);
});
