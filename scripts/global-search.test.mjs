import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { searchCircle, searchRoomHistory, roomSearchInput, validGlobalQuery } from "../src/lib/social/global-search.server.ts";

test("global search validates and bounds input before querying", async () => {
  assert.equal(validGlobalQuery("  hello  "), "hello");
  assert.throws(() => roomSearchInput({ roomId: "../bad/id", query: "hello" }), /Invalid/);
  assert.throws(() => validGlobalQuery({ userId: "other", query: "ok" }), /Invalid/);
  assert.throws(() => validGlobalQuery("a".repeat(121)), /Invalid/);
  assert.deepEqual(await searchCircle(() => assert.fail("must not query"), "viewer", " a "), []);
});

test("global search returns only recent visible conversations and treats input literally", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(readFileSync("migrations/0006_circle.sql", "utf8"));
  await db.exec(`
    create table "user" (id text primary key, name text);
    create table circle_agent (user_id text primary key);
    alter table room_files add column blob_path text;
    create table file_uploads (room_id text, blob_path text);
  `);
  await db.exec(readFileSync("migrations/0071_circle_management.sql", "utf8"));
  await db.exec(readFileSync("migrations/0127_chat_seal.sql", "utf8"));
  await db.exec(`
    insert into "user" values ('me','Viewer'), ('other','Unaffiliated'), ('blocked','Blockee'), ('robot','Agent'), ('friend','My Friend');
    insert into circle_agent values ('robot');
    insert into circle_blocks(blocker_id, blocked_id) values ('blocked','me');
    insert into rooms(id,kind,title,created_by) values
      ('visible-room','group','General Desk','me'),
      ('private-room','group','Private Alpha','other'),
      ('blocked-room','dm',null,'me'),
      ('agent-room','dm',null,'me'),
      ('friend-room','dm',null,'me');
    insert into room_members(room_id,user_id) values
      ('visible-room','me'), ('visible-room','other'),
      ('private-room','other'),
      ('blocked-room','me'), ('blocked-room','blocked'),
      ('agent-room','me'), ('agent-room','robot'),
      ('friend-room','me'), ('friend-room','friend');
    insert into room_messages(id,room_id,user_id,body) values
      ('visible','visible-room','other','Alpha and 50%_ confirmed'),
      ('hidden','visible-room','other','Try hidden-needle'),
      ('private','private-room','other','Alpha private unreadable'),
      ('blocked','blocked-room','blocked','Alpha blocked unreadable'),
      ('agent','agent-room','robot','Alpha agent debug');
    insert into circle_hidden_messages(user_id,message_id) values ('me','hidden');
    insert into room_messages(id,room_id,user_id,body,created_at) values
      ('old','friend-room','friend','obsolete needle','2024-01-01');
    insert into room_messages(id,room_id,user_id,body,created_at)
      select 'new-' || i, 'friend-room', 'friend', 'other message', '2025-01-01'::timestamptz
      from generate_series(1,100) i;
  `);
  const sql = async (strings, ...values) => {
    const command = strings.reduce((out, str, i) => out + str + (i < values.length ? "$" + (i + 1) : ""), "");
    return (await db.query(command, values)).rows;
  };
  assert.deepEqual(await searchCircle(sql, "me", "ALPHA"), [
    { roomId: "visible-room", title: "General Desk", snippet: "Alpha and 50%_ confirmed" },
  ]);
  assert.deepEqual(await searchCircle(sql, "me", "50%_"), [
    { roomId: "visible-room", title: "General Desk", snippet: "Alpha and 50%_ confirmed" },
  ]);
  assert.deepEqual(await searchCircle(sql, "me", "friend"), [{ roomId: "friend-room", title: "My Friend", snippet: null }]);
  assert.deepEqual(await searchCircle(sql, "me", "hidden-needle"), []);
  assert.deepEqual(await searchCircle(sql, "me", "obsolete needle"), []);
  assert.deepEqual(await searchCircle(sql, "me", "%%"), []);
  assert.deepEqual(await searchCircle(sql, "other", "hidden-needle"), [
    { roomId: "visible-room", title: "General Desk", snippet: "Try hidden-needle" },
  ]);
  assert.deepEqual((await searchRoomHistory(sql, "me", { roomId: "friend-room", query: "obsolete needle" })).map(hit => hit.messageId), ["old"]);
  for (const roomId of ["private-room", "blocked-room", "agent-room"]) {
    assert.deepEqual(await searchRoomHistory(sql, "me", { roomId, query: "alpha" }), []);
  }
  assert.deepEqual(await searchRoomHistory(sql, "me", { roomId: "visible-room", query: "hidden-needle" }), []);
  assert.equal((await searchRoomHistory(sql, "me", { roomId: "visible-room", query: "50%_" }))[0]?.messageId, "visible");
  await db.query("delete from room_members where room_id = 'visible-room' and user_id = 'me'");
  assert.deepEqual(await searchCircle(sql, "me", "alpha"), []);
  assert.deepEqual(await searchRoomHistory(sql, "me", { roomId: "visible-room", query: "alpha" }), []);
});

test("sealed messages are found by their words, stay unread in the database and open only with the key", async (t) => {
  const { randomBytes } = await import("node:crypto");
  const { LOST, forgetKeys, openRows, openText, roomScope, sealerFor } = await import("../src/lib/seal/seal.server.ts");
  process.env.VVVION_CHAT_KEY = randomBytes(32).toString("base64");
  const db = new PGlite();
  t.after(async () => { delete process.env.VVVION_CHAT_KEY; delete process.env.VVVION_CHAT_KEY_OLD; await db.close(); });
  await db.exec(readFileSync("migrations/0006_circle.sql", "utf8"));
  await db.exec(`create table "user" (id text primary key, name text); create table circle_agent (user_id text primary key); alter table room_files add column blob_path text; create table file_uploads (room_id text, blob_path text);`);
  await db.exec(readFileSync("migrations/0071_circle_management.sql", "utf8"));
  await db.exec(readFileSync("migrations/0127_chat_seal.sql", "utf8"));
  await db.exec(`insert into "user" values ('me','Viewer'), ('other','Friend'); insert into rooms(id,kind,title,created_by) values ('visible-room','group','Desk','me'); insert into room_members(room_id,user_id) values ('visible-room','me'), ('visible-room','other');`);
  const sql = async (strings, ...values) => (await db.query(strings.reduce((out, str, i) => out + str + (i < values.length ? "$" + (i + 1) : ""), ""), values)).rows;
  const seal = await sealerFor(roomScope("visible-room"), sql);
  const kept = seal.text("m1", "Встреча у фонтана, https://a.example");
  await sql`insert into room_messages(id,room_id,user_id,body,refs) values ('m1','visible-room','other',${kept.body},${kept.refs}::text[]), ('m2','visible-room','other','открытый фонтан',null)`;
  assert.deepEqual(kept.refs, ["link"]);
  assert.equal((await db.query("select count(*)::int as n from room_messages where body like '%Встреча%'")).rows[0].n, 0);
  assert.equal((await searchCircle(sql, "me", "ВСТРЕЧА"))[0]?.snippet, "Встреча у фонтана, https://a.example");
  assert.deepEqual((await searchRoomHistory(sql, "me", { roomId: "visible-room", query: "фонтан" })).map((hit) => hit.messageId).sort(), ["m1", "m2"]);
  assert.deepEqual(await searchCircle(sql, "me", "vvs1"), []);
  // Another master key: the old words wait for the old key, new ones are sealed by a new one.
  const old = process.env.VVVION_CHAT_KEY;
  process.env.VVVION_CHAT_KEY = randomBytes(32).toString("base64"); forgetKeys();
  assert.equal(await openText("m1", kept.body, sql), LOST);
  const next = (await sealerFor(roomScope("visible-room"), sql)).text("m3", "новое");
  process.env.VVVION_CHAT_KEY_OLD = old; forgetKeys();
  assert.deepEqual((await openRows([{ id: "m1", body: kept.body }, { id: "m3", body: next.body }], [{ key: "body", id: (row) => row.id }], sql)).map((row) => row.body), ["Встреча у фонтана, https://a.example", "новое"]);
  // A spoiled key is an error, never a quiet writing in the open.
  process.env.VVVION_CHAT_KEY = "short"; forgetKeys();
  await assert.rejects(sealerFor(roomScope("visible-room"), sql), /Ключ шифрования/);
});
