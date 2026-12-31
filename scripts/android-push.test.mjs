// Notifications of the Android app over Google: the address, the silent word back, several messages in a row, quiet hours and reading elsewhere.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "vite";
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: "space-vvvion-app", client_email: "a@example.test", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });

const sent = [], dead = new Set();
let busy = 0, closed = 0;
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("https://oauth2.googleapis.com/")) return Response.json({ access_token: "t" + Math.random(), expires_in: 3600 });
  if (!url.startsWith("https://fcm.googleapis.com/")) return real(input, init);
  assert.equal(url, "https://fcm.googleapis.com/v1/projects/space-vvvion-app/messages:send");
  if (busy-- > 0) return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
  if (closed-- > 0) return Response.json({ error: { status: "UNAUTHENTICATED" } }, { status: 401 });
  const { message } = JSON.parse(init.body);
  if (dead.has(message.token)) return Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
  for (const value of Object.values(message.data)) assert.equal(typeof value, "string");
  sent.push(message);
  return Response.json({ name: "ok" });
};
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const push = await vite.ssrLoadModule("/src/lib/social/push.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('a','Айгерим','a@example.test',true), ('b','Борис','b@example.test',true)`;
  const room = "7d0c5a52-6f0e-4b0e-9a55-1f3f7f0c1a11";
  await sql`insert into rooms (id, kind, dm_key, created_by) values (${room},'dm','a:b','a')`;
  await sql`insert into room_members (room_id, user_id) values (${room},'a'), (${room},'b')`;
  const fresh = "n".repeat(140), old = "o".repeat(140), gone = "g".repeat(140);
  const take = () => sent.splice(0).map((message) => ({ to: message.token === fresh ? "new" : "old", ...message.data, priority: message.android.priority }));

  assert.deepEqual(await push.connectPhone("b", "short", "4.23.0"), { ready: false });
  assert.deepEqual(await push.connectPhone("b", fresh, "4.23.0"), { ready: true });
  assert.deepEqual(take().map(({ kind, priority }) => [kind, priority]), [["ping", "HIGH"]]);
  dead.add(gone);
  assert.deepEqual(await push.connectPhone("b", gone, "4.23.0"), { ready: false });
  assert.equal((await sql`select count(*)::int as n from push_tokens where user_id = 'b'`)[0].n, 1, "an address Google does not know is not kept");
  await push.registerPushToken("b", old, "4.22.0");

  await push.savePushSettings("b", { ...(await push.getPushSettings("b")), preview: true });
  await push.pushRoomMessage(room, "a", "Первое", false);
  const first = take();
  assert.deepEqual(first.map(({ to, body, kind, id, title }) => [to, title, body, kind, id]).sort(), [["new", "Айгерим", "Первое", "message", `msg:${room}`], ["old", "Айгерим", "Первое", "message", `msg:${room}`]]);
  assert.equal(new Set(first.map((row) => row.n)).size, 1);
  await push.pushRoomMessage(room, "a", "Второе", false);
  const second = take();
  assert.deepEqual(second.map(({ to, body }) => [to, body]), [["new", "Второе"]], "the new app joins messages itself, the old one is not flooded");
  assert.notEqual(second[0].n, first[0].n);

  await push.touchPresence("b");
  await push.pushRoomMessage(room, "a", "На сайте", false);
  assert.deepEqual(take().map(({ to, seen }) => [to, seen]), [["new", "1"]]);
  await sql`delete from user_presence`;

  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "UTC" }).format(new Date()));
  await push.savePushSettings("b", { ...(await push.getPushSettings("b")), quietFrom: hour, quietTo: (hour + 2) % 24, timeZone: "UTC" });
  await push.pushRoomMessage(room, "a", "Ночью", false);
  assert.deepEqual(take().map(({ to, quiet }) => [to, quiet]), [["new", "1"]], "at night it comes without a sound");
  await push.savePushSettings("b", { ...(await push.getPushSettings("b")), quietFrom: 0, quietTo: 0 });

  await push.pushRead("b", room);
  const read = take();
  assert.deepEqual(read.map(({ to, kind, id, priority }) => [to, kind, id, priority]), [["new", "read", `msg:${room}`, "NORMAL"]], "a silent word is not urgent");
  assert.ok(Number(read[0].ts) > 1.7e12, "it says when the chat was read");

  busy = 1;
  await push.sendPush("b", "money", { id: "m1", title: "Пополнение", body: "+1 000", url: "/?place=bank" });
  assert.deepEqual(take().map(({ to }) => to).sort(), ["new", "old"], "a busy Google is asked once more");
  closed = 1;
  await push.sendPush("b", "money", { id: "m2", title: "Пополнение", body: "+1 000", url: "/?place=bank" });
  assert.deepEqual(take().map(({ to }) => to).sort(), ["new", "old"]);

  dead.add(old);
  await push.sendPush("b", "money", { id: "m3", title: "Пополнение", body: "+1 000", url: "/?place=bank" });
  assert.deepEqual((await sql`select token from push_tokens where user_id = 'b'`).map((row) => row.token), [fresh]);
  await push.connectPhone("a", fresh, "4.23.0");
  assert.equal((await sql`select user_id from push_tokens where token = ${fresh}`)[0].user_id, "a", "the phone belongs to who is signed in now");
  await push.unregisterPushToken("a", fresh);
  assert.equal((await sql`select count(*)::int as n from push_tokens`)[0].n, 0);
  console.log("android push: ok");
} finally { await vite.close(); }
process.exit(0);
