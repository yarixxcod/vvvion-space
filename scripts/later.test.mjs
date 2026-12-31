// Messages and posts sent later, the limit of username changes, transfers and contacts in a chat, and pushes about files.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "vite";
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: "space-vvvion-app", client_email: "a@example.test", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
const sent = [];
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("https://oauth2.googleapis.com/")) return Response.json({ access_token: "t", expires_in: 3600 });
  if (!url.startsWith("https://fcm.googleapis.com/")) return real(input, init);
  sent.push(JSON.parse(init.body).message.data);
  return Response.json({ name: "ok" });
};
const calm = () => new Promise((done) => setTimeout(done, 400));
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const load = (path) => vite.ssrLoadModule(path);
  const later = await load("/src/lib/social/later.server.ts");
  const files = await load("/src/lib/social/circle-files.ts");
  const { circleAct, circleRoom } = await load("/src/lib/mobile/circle.server.ts");
  const { handleSaved } = await load("/src/lib/social/handles.ts");
  const { mobileWall } = await load("/src/lib/mobile/wall.server.ts").then((mod) => ({ mobileWall: mod.wallAct }));
  const push = await load("/src/lib/social/push.server.ts");
  const { getSql } = await load("/src/lib/db.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('a','Айгерим','a@example.test',true), ('b','Борис','b@example.test',true), ('c','Вера','c@example.test',true)`;
  const room = "7d0c5a52-6f0e-4b0e-9a55-1f3f7f0c1a11";
  await sql`insert into rooms (id, kind, dm_key, created_by) values (${room},'dm','a:b','a')`;
  await sql`insert into room_members (room_id, user_id) values (${room},'a'), (${room},'b')`;
  await sql`insert into friend_links (from_id, to_id, status) values ('a','b','accepted')`;
  await push.connectPhone("b", "n".repeat(140), "4.23.0"); await push.connectPhone("a", "a".repeat(140), "4.23.0");
  sent.length = 0;
  const soon = () => new Date(Date.now() + 3_600_000).toISOString();
  const pass = (id) => sql`update scheduled_messages set due_at = now() - interval '1 second', held_until = null where id = ${id}`;
  const texts = async () => (await circleRoom("b", new URLSearchParams({ id: room }))).rows;

  await assert.rejects(later.laterPut("a", { roomId: room, body: "x", dueAt: new Date(Date.now() - 1000).toISOString() }), /прошло/);
  await assert.rejects(later.laterPut("c", { roomId: room, body: "x", dueAt: soon() }), /не найдена|недоступ|друз/i);
  const one = await later.laterPut("a", { roomId: room, body: "С Новым годом", dueAt: soon() });
  await later.sendDue();
  assert.equal((await texts()).length, 0, "nothing goes before its time");
  assert.equal((await later.laterList("a", room))[0].body, "С Новым годом");
  assert.equal((await later.laterList("b", room)).length, 0, "the other person does not see it");
  await later.laterChange("a", { id: one.id, do: "text", body: "С Новым годом!" });
  await assert.rejects(later.laterChange("b", { id: one.id, do: "delete" }), /удалено/);
  await pass(one.id);
  await Promise.all([later.sendDue(), later.sendDue()]);
  await later.sendDue();
  let rows = await texts();
  assert.deepEqual(rows.map((row) => row.body), ["С Новым годом!"], "it goes once");
  assert.equal((await later.laterList("a", room)).length, 0);
  await calm();
  assert.deepEqual(sent.filter((row) => row.kind === "message").length, 1);

  // A file that waits.
  const ask = async (body) => { const answer = await files.handleCircleUpload(new Request("https://vvvion.space/api/circle-file", { method: "POST", body: JSON.stringify(body) }), "a"); return answer.json(); };
  const upload = async (name, mime) => { const { id } = await ask({ op: "start", roomId: room, name, mime, size: 5 }); assert.ok(id); await ask({ op: "chunk", id, index: 0, data: Buffer.from("hello").toString("base64") }); return id; };
  const file = await upload("a.txt", "text/plain");
  const two = await later.laterPut("a", { roomId: room, body: "", uploads: [file], dueAt: soon() });
  await assert.rejects(later.laterPut("a", { roomId: room, body: "", uploads: [file], dueAt: soon() }), /целиком/);
  assert.equal((await later.laterList("a", room))[0].files[0].name, "a.txt");
  await pass(two.id); await later.sendDue();
  rows = await texts();
  assert.equal(rows.at(-1).files[0].name, "a.txt");
  const gone = await upload("b.txt", "text/plain");
  const three = await later.laterPut("a", { roomId: room, body: "нет", uploads: [gone], dueAt: soon() });
  await later.laterChange("a", { id: three.id, do: "delete" });
  assert.equal((await sql`select 1 from file_uploads where id = ${gone}`).length, 0, "its files are deleted too");
  await calm(); sent.length = 0;

  // An ordinary file says so in a push.
  const plain = await upload("c.txt", "text/plain");
  await ask({ op: "finish", id: plain, body: "" });
  await calm();
  assert.equal(sent.filter((row) => row.kind === "message").length, 1, "a file is a message and rings");

  // Not friends any more: the author learns about it, and the message stays.
  const four = await later.laterPut("a", { roomId: room, body: "поздно", dueAt: soon() });
  const ties = await sql`select * from friend_links`;
  await sql`delete from friend_links`;
  await pass(four.id); sent.length = 0; await later.sendDue(); await calm();
  const [stuck] = await later.laterList("a", room);
  assert.ok(stuck.problem); assert.ok(sent.some((row) => /не ушло/.test(row.title)));
  for (const tie of ties) await sql`insert into friend_links (from_id, to_id, status) values (${tie.from_id}, ${tie.to_id}, 'accepted')`;
  await later.laterChange("a", { id: four.id, do: "now" });
  assert.equal((await texts()).at(-1).body, "поздно");

  // Money, a contact and a place.
  const bank = await load("/src/lib/social/bank.ts");
  await bank.ensureWallet("a"); await sql`update wallets set balance = 500 where user_id = 'a'`;
  await circleAct("a", { action: "money", roomId: room, amount: 120, note: "за кофе" });
  let card = (await texts()).at(-1).cards[0];
  assert.deepEqual([card.kind, card.title, card.note, card.from], ["pay", "120", "за кофе", "a"]);
  await assert.rejects(circleAct("a", { action: "money", roomId: room, amount: 5000 }), /Не хватает/);
  assert.equal(Number((await sql`select balance from wallets where user_id = 'a'`)[0].balance), 380);
  const mark = (await sql`select id from wallet_transfers where from_id = 'a' and to_id = 'b' and amount = 120`)[0].id;
  await circleAct("b", { action: "send", roomId: room, text: `⟦pay:${mark}⟧ вот` });
  assert.equal((await texts()).at(-1).cards.length, 0, "nobody shows another person's transfer as their own");
  await circleAct("a", { action: "contact", roomId: room, personId: "b" });
  card = (await texts()).at(-1).cards[0]; assert.deepEqual([card.kind, card.title], ["person", "Борис"]);
  await assert.rejects(circleAct("a", { action: "contact", roomId: room, personId: "c" }), /друга/);
  await circleAct("a", { action: "spot", roomId: room, lat: 43.23812, lon: 76.94523 });
  card = (await texts()).at(-1).cards[0]; assert.deepEqual([card.kind, card.lat, card.lon], ["geo", 43.23812, 76.94523]);
  await assert.rejects(circleAct("a", { action: "spot", roomId: room, lat: "x", lon: 1 }), /Место/);

  // A post.
  const media = await load("/src/lib/social/post-media.server.ts");
  const form = new FormData(); form.set("body", "Запись на потом"); form.set("dueAt", soon());
  const answer = await media.handlePostPublish(new Request("https://vvvion.space/api/posts", { method: "POST", body: form }), "a").then((it) => it.json());
  assert.ok(answer.id && answer.dueAt, JSON.stringify(answer));
  const seen = async () => (await sql`select 1 from posts where id = ${answer.id} and hidden_at is null`).length;
  await later.sendDue(); assert.equal(await seen(), 0);
  assert.equal((await later.laterPosts("a"))[0].post.body, "Запись на потом");
  await assert.rejects(mobileWall("b", { action: "post-later", postId: answer.id, do: "now" }), /опубликована|удалена/);
  await sql`update scheduled_posts set due_at = now()`; await later.sendDue(); assert.equal(await seen(), 1);
  assert.equal((await later.laterPosts("a")).length, 0);

  // Five changes a month.
  assert.ok(handleSaved);
  for (const name of ["name_1", "name_2", "name_3", "name_4", "name_5"]) { await handleSaved("a", name); await handleSaved("a", name); }
  await assert.rejects(handleSaved("a", "name_6"), /5 раз в месяц/);
  await handleSaved("a", ""); await assert.rejects(handleSaved("a", "name_7"), /5 раз в месяц/);
  await sql`update handle_changes set changed_at = now() - interval '31 days'`;
  await handleSaved("a", "name_7");
  console.log("later: ok");
} finally { await vite.close(); }
process.exit(0);
