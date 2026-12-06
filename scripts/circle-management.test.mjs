import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";

delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
const paths = [];
try {
  const { getSql, withTransaction } = await vite.ssrLoadModule("/src/lib/db.ts");
  const { changeCircleContact, changeRoomMessage, circleHasBlock, forwardRoomText, hideCircleHistory, leaveCircleGroup, modifyCircleGroup, setCircleHeart, setCircleReaction } =
    await vite.ssrLoadModule("/src/lib/social/circle-management.server.ts");
  const { drainCircleBlobGc, queueCircleAccountBlobs } = await vite.ssrLoadModule("/src/lib/social/circle-blob-gc.server.ts");
  const sql = await getSql();
  const people = ["mgmt-owner", "mgmt-friend", "mgmt-invite", "mgmt-outsider"];
  const [owner, peer, invite, outsider] = people;
  for (const id of people) {
    await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${id + "@example.test"}, true)`;
  }
  for (const other of [peer, invite]) {
    await sql`insert into friend_links (from_id, to_id, status) values (${owner}, ${other}, 'accepted')`;
  }
  const room = randomUUID();
  const dest = randomUUID();
  const dm = randomUUID();
  await sql`
    insert into rooms (id, kind, title, created_by, dm_key)
    values (${room}, 'group', 'First', ${owner}, null),
           (${dest}, 'group', 'Second', ${owner}, null),
           (${dm}, 'dm', null, ${owner}, ${[owner, peer].sort().join("|")})
  `;
  for (const id of [room, dest, dm]) {
    await sql`insert into room_members (room_id, user_id) values (${id}, ${owner}), (${id}, ${peer})`;
  }
  await assert.rejects(modifyCircleGroup(peer, room, { action: "rename", title: "No" }), /владелец/);
  await assert.rejects(modifyCircleGroup(owner, room, { action: "add", personId: outsider }), /друзьям/);
  await modifyCircleGroup(owner, room, { action: "rename", title: "Renamed" });
  await modifyCircleGroup(owner, room, { action: "add", personId: invite });
  await modifyCircleGroup(owner, room, { action: "remove", personId: invite });
  assert.equal((await sql`select title from rooms where id = ${room}`)[0].title, "Renamed");
  assert.equal((await sql`select count(*) as n from room_members where room_id = ${room}`)[0].n, 2);

  const message = randomUUID();
  const reply = randomUUID();
  const file = randomUUID();
  const sharesFile = randomUUID();
  await sql`
    insert into room_messages (id, room_id, user_id, body, reply_to_id)
    values (${message}, ${room}, ${owner}, 'Some text', null),
           (${reply}, ${room}, ${peer}, 'Quoted', ${message}),
           (${sharesFile}, ${dest}, ${owner}, 'Other ref', null)
  `;
  await sql`
    insert into file_uploads (id, room_id, user_id, name, mime, size)
    values (${file}, ${room}, ${owner}, 'a.txt','text/plain',1)
  `;
  await sql`insert into file_chunks (id, idx, data) values (${file}, 0, 'YQ==')`;
  await sql`
    insert into room_files (id, room_id, message_id, user_id, name, mime, size, data, blob_path)
    values (${file}, ${room}, ${message}, ${owner}, 'a.txt', 'text/plain', 1, '', ${file}),
           (${randomUUID()}, ${dest}, ${sharesFile}, ${owner}, 'a.txt', 'text/plain', 1, '', ${file})
  `;
  const dir = join(process.cwd(), ".data", "circle-files");
  await mkdir(dir, { recursive: true });
  const legacy = join(dir, file);
  paths.push(legacy);
  await writeFile(legacy, "a", { flag: "wx" });

  await assert.rejects(changeRoomMessage(peer, { roomId: room, messageId: message, action: "edit", body: "Oops" }), /только автору/);
  await assert.rejects(changeRoomMessage(outsider, { roomId: room, messageId: message, action: "hide", body: "" }), /Переписка не найдена/);
  await changeRoomMessage(owner, { roomId: room, messageId: message, action: "edit", body: "Updated" });
  const [updated] = await sql`select body, edited_at from room_messages where id = ${message}`;
  assert.equal(updated.body, "Updated");
  assert.ok(updated.edited_at);
  await assert.rejects(forwardRoomText(outsider, room, message, dest), /Переписка не найдена/);
  const { id: forwarded } = await forwardRoomText(peer, room, message, dest);
  assert.equal((await sql`select body from room_messages where id = ${forwarded}`)[0].body, "Updated");
  assert.equal((await sql`select count(*) as n from room_files where message_id = ${forwarded}`)[0].n, 0);
  const [activityBefore] = await sql`select updated_at::text as stamp from rooms where id = ${room}`;
  const reaction = { roomId: room, messageId: message, reaction: "sparkles", active: true };
  assert.deepEqual(await setCircleReaction(peer, reaction), [{ reaction: "sparkles", count: 1, mine: true }]);
  await setCircleReaction(peer, reaction);
  assert.deepEqual(await setCircleReaction(owner, reaction), [{ reaction: "sparkles", count: 2, mine: true }]);
  assert.deepEqual(await setCircleReaction(owner, { ...reaction, active: false }), [{ reaction: "sparkles", count: 1, mine: false }]);
  assert.deepEqual((await sql`select updated_at::text as stamp, reaction_version::int as version from rooms where id = ${room}`)[0], { stamp: activityBefore.stamp, version: 3 });
  await assert.rejects(setCircleReaction(outsider, reaction), /Переписка не найдена/);
  await assert.rejects(setCircleReaction(peer, { ...reaction, roomId: dest }), /Сообщение недоступно/);
  const heart = { roomId: room, messageId: message, liked: true };
  assert.deepEqual(await setCircleHeart(peer, heart), { likes: 1, liked: true });
  assert.deepEqual(await setCircleHeart(peer, heart), { likes: 1, liked: true });
  await assert.rejects(setCircleHeart(outsider, heart), /Переписка не найдена/);
  assert.deepEqual((await sql`select updated_at::text as stamp, reaction_version::int as version from rooms where id = ${room}`)[0], { stamp: activityBefore.stamp, version: 4 });
  await changeRoomMessage(peer, { roomId: room, messageId: message, action: "hide", body: "" });
  await assert.rejects(setCircleReaction(peer, reaction), /Сообщение недоступно/);
  await assert.rejects(setCircleHeart(peer, heart), /Сообщение недоступно/);
  assert.equal((await sql`select count(*) as n from circle_hidden_messages where message_id = ${message} and user_id = ${peer}`)[0].n, 1);
  await assert.rejects(forwardRoomText(peer, room, message, dest), /только текст/);

  await changeRoomMessage(owner, { roomId: room, messageId: message, action: "delete", body: "" });
  await drainCircleBlobGc();
  assert.equal((await sql`select reply_to_id from room_messages where id = ${reply}`)[0].reply_to_id, null);
  assert.equal((await sql`select count(*)::int as n from circle_message_reactions where message_id = ${message}`)[0].n, 0);
  assert.equal((await sql`select count(*) as n from file_chunks where id = ${file}`)[0].n, 1);
  assert.equal(await readFile(legacy, "utf8"), "a");
  await changeRoomMessage(owner, { roomId: dest, messageId: sharesFile, action: "delete", body: "" });
  await drainCircleBlobGc();
  assert.equal((await sql`select count(*) as n from file_chunks where id = ${file}`)[0].n, 0);
  await assert.rejects(readFile(legacy), { code: "ENOENT" });

  await changeCircleContact(owner, peer, "block");
  assert.equal(await circleHasBlock(sql, owner, peer), true);
  assert.equal(await circleHasBlock(sql, peer, owner), true);
  assert.equal((await sql`select count(*) as n from friend_links where from_id = ${owner} and to_id = ${peer}`)[0].n, 0);
  await assert.rejects(forwardRoomText(peer, room, reply, dm), /Переписка не найдена/);
  await changeCircleContact(peer, owner, "unblock");
  assert.equal(await circleHasBlock(sql, peer, owner), true);
  await changeCircleContact(owner, peer, "unblock");
  assert.equal(await circleHasBlock(sql, peer, owner), false);
  await changeCircleContact(owner, invite, "remove");
  assert.equal((await sql`select count(*) as n from friend_links where from_id = ${owner} and to_id = ${invite}`)[0].n, 0);

  await hideCircleHistory(peer, dest);
  assert.equal((await sql`select count(*) as n from circle_hidden_messages where message_id = ${forwarded} and user_id = ${peer}`)[0].n, 1);
  assert.equal((await sql`select count(*) as n from circle_hidden_messages where message_id = ${forwarded} and user_id = ${owner}`)[0].n, 0);
  assert.equal((await sql`select count(*) as n from room_messages where id = ${forwarded}`)[0].n, 1);

  await modifyCircleGroup(owner, room, { action: "transfer", personId: peer });
  await leaveCircleGroup(room, owner);
  assert.equal((await sql`select created_by from rooms where id = ${room}`)[0].created_by, peer);
  await leaveCircleGroup(room, peer);
  assert.equal((await sql`select count(*) as n from rooms where id = ${room}`)[0].n, 0);

  const abandonedUpload = randomUUID();
  await sql`insert into file_uploads (id, room_id, user_id, name, mime, size)
    values (${abandonedUpload}, 'chat', ${owner}, 'b.txt', 'text/plain', 1)`;
  await sql`insert into file_chunks (id, idx, data) values (${abandonedUpload}, 0, 'Yg==')`;
  await assert.rejects(withTransaction(async (tx) => {
    await queueCircleAccountBlobs(tx, owner);
    throw new Error("rollback fixture");
  }), /rollback fixture/);
  assert.equal((await sql`select count(*) as n from circle_blob_gc where id = ${abandonedUpload}`)[0].n, 0);
  await withTransaction((tx) => queueCircleAccountBlobs(tx, owner));
  await drainCircleBlobGc();
  assert.equal((await sql`select count(*) as n from file_chunks where id = ${abandonedUpload}`)[0].n, 0);
  console.log("Circle management permissions, block/removal/leave, safe text forwarding, edit/hide, and committed blob cleanup passed.");
} finally {
  await Promise.all(paths.map((path) => unlink(path).catch(() => undefined)));
  await vite.close();
}
