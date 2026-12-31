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
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("exports", "require", outputText)(exports, resolve);
  return exports;
}

test("Circle pages preserve recent files, safely acknowledge writes, and keep peer permissions", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  let unreadFailure = false;
  function sqlFor(db) {
    const sql = (parts, ...args) =>
      sql.query(parts.reduce((text, next, index) => text + (index ? "$" + index : "") + next, ""), args);
    sql.query = async (query, params) => {
      if (unreadFailure && query.includes("join room_members me")) throw Error("temporary database problem");
      return (await db.query(query, params)).rows;
    };
    return sql;
  }
  const sql = sqlFor(pg);
  const db = { getSql: async () => sql, withTransaction: (fn) => pg.transaction((tx) => fn(sqlFor(tx))) };
  const sends = load("src/lib/social/circle-send-policy.server.ts", require);
  let caller = "alice";
  const messenger = load("src/lib/social/messenger.ts", (id) => {
    if (id === "@/lib/db") return db;
    if (id === "./circle-send-policy.server") return sends;
    if (id === "./circle-self.server") return load("src/lib/social/circle-self.server.ts", require);
    if (id === "@/lib/auth/middleware") return {};
    if (id === "@/lib/social/access") return { assertActive: async () => {} };
    if (id === "@/lib/social/achievements") return { grantAchievement: async () => {} };
    if (id === "@/lib/social/message-likes.server") return { ensureMessageLikes: async () => {} };
    if (id === "./circle-agent.server") return { assertAgentRecipient: async () => {} };
    if (id === "@/lib/social/circle-reactions") return load("src/lib/social/circle-reactions.ts", require);
    if (id === "@/lib/social/people-query") return { peopleQuery: (q) => String(q).toLowerCase(), peopleLike: (q) => "%" + q + "%" };
    if (id === "@/lib/social/push.server") return { pushRoomMessage: async () => {} };
    if (id === "@/lib/social/telegram.server") return { notifyUser: async () => {}, senderName: async () => "" };
    if (id === "@/lib/seal/seal.server") return { openRows: async (rows) => rows, openPiece: async (_id, _index, data) => Buffer.from(data, "base64"), roomScope: (id) => id, sealerFor: async () => ({ on: false, text: (_id, body) => ({ body, refs: null }), piece: (_id, _index, data) => data }) };
    if (id === "@/lib/social/round-note") return load("src/lib/social/round-note.ts", require);
    if (id === "@/lib/stickers") return { stickerCode: () => null };
    if (id === "@/lib/screen/mark") return { postMark: (id) => "post:" + id, cardWords: () => "", hasCards: () => false, splitChat: (text) => ({ text, books: [], posts: [], mega: [], screen: [], pay: [], people: [], geo: [] }) };
    if (id === "@tanstack/react-start") return {
      createServerOnlyFn: (fn) => fn, createServerFn: () => {
        let validate = (data) => data;
        const api = {
          middleware: () => api,
          validator: (fn) => { validate = fn; return api; },
          handler: (fn) => (data) => Promise.resolve().then(() => fn({ context: { userId: caller }, data: validate(data) })),
        };
        return api;
      },
    };
    return require(id);
  });

  for (const file of readdirSync("migrations").filter((name) => name.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync("migrations/" + file, "utf8"));
  }
  await pg.exec(`
    insert into "user" (id, name, email, "emailVerified") values
      ('alice','Alice','alice@example.invalid',true), ('bob','Bob','bob@example.invalid',true),
      ('carol','Carol','carol@example.invalid',true);
    insert into friend_links(from_id,to_id,status) values ('alice','bob','accepted');
    insert into rooms (id,kind,title,created_by) values ('group','group','Test','alice'),('other','group','Other','bob');
    insert into room_members (room_id,user_id,last_read_at) values ('group','alice','2020-01-01'),
      ('group','bob','2022-10-01'),('group','carol','2020-01-01'),('other','bob','2020-01-01');
    insert into room_messages (id,room_id,user_id,body,created_at)
      select 'm-' || lpad(i::text, 3, '0'),'group',case when i=130 then 'alice' else 'bob' end,
        'x'||i,'2022-01-02T00:00:00.123456Z'::timestamptz from generate_series(1,130) i;
    insert into room_files (id,room_id,message_id,user_id,name,mime,size,data,created_at)
      select 'f-' || i,'group','m-'||lpad((1+(i/3))::text, 3, '0'),'alice','test','text/plain',1,'YQ==',
        '2022-01-02T00:00:00Z'::timestamptz from generate_series(0,389) i;
    insert into room_messages (id,room_id,user_id,body) values ('other-message','other','bob','elsewhere');
  `);

  assert.deepEqual(await messenger.countUnread(), { n: 129 });
  unreadFailure = true;
  await assert.rejects(messenger.countUnread(), /temporary database problem/);
  unreadFailure = false;
  const latest = await messenger.listRoomMessages("group");
  assert.equal(latest.length, 120);
  assert.equal(latest[0].id, "m-011");
  assert.equal(latest.at(-1).id, "m-130");
  assert.equal(latest.at(-1).files.length, 3, "attachments past the previous 240 limit included");
  assert.equal(latest.at(-1).readBy, 1);
  assert.equal(latest.at(-1).readerCount, 2);
  assert.equal(latest.at(-1).read, false);
  assert.deepEqual(await messenger.countUnread(), { n: 0 });
  const older = await messenger.listRoomHistory({ roomId: "group", before: latest[0] });
  assert.equal(older.rows.length, 10);
  assert.equal(older.rows[0].id, "m-001");
  assert.equal(older.rows.at(-1).id, "m-010");
  assert.equal(older.hasMore, false);
  await sql`insert into circle_hidden_messages(user_id,message_id) values ('alice','m-130')`;
  assert.equal((await messenger.listRoomMessages("group")).at(-1).id, "m-129");

  const attempts = await Promise.all([messenger.openDm("bob"), messenger.openDm("bob")]);
  assert.equal(attempts[0].id, attempts[1].id);
  const dmId = attempts[0].id;
  assert.equal((await sql`select count(*)::int as n from room_members where room_id=${dmId}`)[0].n, 2);
  await assert.rejects(messenger.sendRoomMessage({ roomId: dmId, body: "reply", replyToId: "other-message" }), /для ответа не найдено/);
  await assert.rejects(messenger.sendRoomMessage({ roomId: "group", body: "hidden", replyToId: "m-130" }), /для ответа не найдено/);
  const sent = await messenger.sendRoomMessage({
    roomId: "group", body: "reply", replyToId: "m-129", files: [{ name: "file.txt", mime: "text/plain", data: "YQ==" }],
  });
  const posted = (await messenger.listRoomMessages("group")).at(-1);
  assert.equal(sent.id, posted.id);
  assert.equal(sent.createdAt, posted.createdAt);
  assert.deepEqual(posted.replyTo, { id: "m-129", body: "x129", name: "Bob" });
  assert.equal(posted.files.length, 1);

  // The private room: opened once, writable, shown under its own name, never "online".
  const own = await Promise.all([messenger.openDm("alice"), messenger.openDm("alice")]);
  assert.equal(own[0].id, own[1].id);
  await messenger.sendRoomMessage({ roomId: own[0].id, body: "заметка" });
  await sql`insert into circle_presence(user_id, seen_at) values ('bob', now())`;
  const rooms = await messenger.listRooms();
  const saved = rooms.find((room) => room.saved);
  assert.deepEqual([saved.id, saved.title, saved.preview, saved.mine, saved.online, saved.peerId], [own[0].id, "Избранное", "заметка", true, false, null]);
  assert.equal(rooms.filter((room) => room.saved).length, 1);
  assert.equal(rooms.find((room) => room.id === dmId).online, true);
  assert.equal(rooms.find((room) => room.id === "group").files, true);
  caller = "bob";
  await assert.rejects(messenger.sendRoomMessage({ roomId: own[0].id, body: "чужое" }), /не найдена/);
  assert.equal((await messenger.listRooms()).some((room) => room.saved), false);
  caller = "alice";

  await sql`insert into circle_blocks (blocker_id, blocked_id) values ('bob','alice')`;
  await assert.rejects(messenger.openDm("bob"), /друзья/);
  await assert.rejects(messenger.sendRoomMessage({ roomId: dmId, body: "blocked" }), /друзьям/);
  assert.deepEqual(await messenger.searchPeople("Bo"), []);
  await assert.rejects(messenger.requestFriend("bob"), /не найден/);
  caller = "carol";
  await assert.rejects(messenger.listRoomMessages(dmId), /не найдена/);
  caller = "alice";
  const post = "6d651a4a-5076-4042-a287-2a92ab8795af";
  await sql`insert into posts (id,user_id,body) values (${post},'alice','post')`;
  await pg.exec(`insert into room_messages(id,room_id,user_id,body)
    select 'rate-'||i,'group','alice','rate' from generate_series(1,39) i`);
  await assert.rejects(messenger.sendFromPlace({ roomId: "group", source: "post", id: post }), /Слишком много сообщений/);
});
