import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import crypto from "node:crypto";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";
import * as core from "../src/lib/calls/core.ts";

async function load(path, imports) {
  const { outputText } = ts.transpileModule(await readFile(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const result = {};
  new Function("require", "exports", outputText)((id) => { if (Object.hasOwn(imports, id)) return imports[id]; throw Error(`Fixture import missing: ${id}`); }, result);
  return result;
}

test("a call: ringing, an answer on one device, signals, the note in the chat", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table "user" (id text primary key,name text,image text); create table rooms (id text primary key);
      insert into "user" values ('alice','Alice',null),('bob','Bob',null),('carol','Carol',null); insert into rooms values ('room-alice-bob'),('room-carol-bob');`);
    await db.exec(await readFile("migrations/0112_calls.sql", "utf8"));
    const sql = (parts, ...params) => db.query(parts.reduce((q, part, index) => q + (index ? "$" + index : "") + part, ""), params).then((r) => r.rows);
    const notes = [], pushed = [];
    const peers = { "room-alice-bob": ["alice", "bob"], "room-carol-bob": ["carol", "bob"] };
    const calls = await load("src/lib/calls/calls.server.ts", {
      "node:crypto": crypto, "@/lib/db": { getSql: async () => sql }, "@/lib/social/access": { assertActive: async () => ({}) }, "./core": core,
      "@/lib/social/messenger": { assertCallableRoom: async (room, me) => { const pair = peers[room]; if (!pair?.includes(me)) throw Error("Этот диалог доступен только друзьям"); return pair.find((id) => id !== me); }, deliverRoomMessage: async (from, data) => { notes.push([from, data.body]); } },
      "@/lib/social/telegram-secret.server": { openBotToken: () => "0123456789abcdef" },
      "@/lib/social/push.server": { allowPush: () => true, pushCall: async (to, call) => { pushed.push([to, call.id]); }, pushCallOver: async (to, id) => { pushed.push([to, "over", id]); } },
    });
    const signal = new AbortController().signal;
    const A = "device-alice-1", B = "device-bob-0001", B2 = "device-bob-0002";
    const query = (values) => new URLSearchParams(values);

    const wait = calls.ringingFor("bob", query({ wait: "1" }), signal);
    const started = await calls.startCall("alice", { roomId: "room-alice-bob", video: true, device: A });
    const id = started.call.id;
    assert.equal(started.call.state, "ringing");
    assert.equal(started.ice[0].urls[0], "stun:stun.cloudflare.com:3478");
    assert.equal((await wait).call.id, id, "the waiting phone is woken at once");
    await assert.rejects(calls.followCall("carol", query({ id, device: "device-carol-1" }), signal));
    await assert.rejects(calls.signalCall("bob", { id, device: B, items: [{ kind: "ice", payload: { candidate: "x" } }] }), /завершён/, "only the caller writes ahead");
    await calls.signalCall("alice", { id, device: A, items: [{ kind: "offer", payload: { sdp: "v=0 early" } }, { kind: "ice", payload: { candidate: "candidate:0" } }] });
    assert.deepEqual((await calls.followCall("bob", query({ id, device: B, state: "ringing" }), signal)).signals, [], "nothing of the caller is shown before the answer");
    assert.equal((await calls.startCall("carol", { roomId: "room-carol-bob", video: false, device: "device-carol-1" })).call.reason, "busy");

    const heard = calls.followCall("alice", query({ id, device: A, state: "ringing", wait: "1" }), signal);
    await calls.answerCall("bob", { id, device: B });
    assert.equal((await heard).call.state, "active");
    await assert.rejects(calls.answerCall("bob", { id, device: B2 }), /другом устройстве/);
    assert.equal((await calls.followCall("bob", query({ id, device: B2, state: "ringing" }), signal)).call.reason, "elsewhere");
    await calls.endCall("bob", { id, device: B2 });
    const ready = await calls.followCall("bob", query({ id, device: B, state: "active" }), signal);
    assert.deepEqual(ready.signals.map((item) => item.kind), ["offer", "ice"], "the letters wait for the one who picked up");
    const next = calls.followCall("bob", query({ id, device: B, state: "active", since: String(ready.signals.at(-1).id), wait: "1" }), signal);
    const before = Date.now();
    await calls.signalCall("alice", { id, device: A, items: [{ kind: "ice", payload: { candidate: "candidate:late" } }] });
    assert.equal((await next).signals[0].payload.candidate, "candidate:late");
    assert.ok(Date.now() - before < 2_000, "a letter wakes the other side at once");
    await sql`delete from call_signals`;
    await calls.signalCall("alice", { id, device: A, items: [{ kind: "offer", payload: { sdp: "v=0\r\n" } }, { kind: "ice", payload: { candidate: "candidate:1" } }] });
    const got = await calls.followCall("bob", query({ id, device: B, state: "active" }), signal);
    assert.deepEqual(got.signals.map((item) => item.kind), ["offer", "ice"]);
    assert.equal((await calls.followCall("alice", query({ id, device: A, state: "active" }), signal)).signals.length, 0, "nobody gets their own signals");
    await calls.endCall("alice", { id, device: A });
    assert.equal((await calls.followCall("bob", query({ id, device: B, state: "active" }), signal)).call.reason, "done");
    assert.equal((await sql`select count(*)::int as n from call_signals`)[0].n, 0);

    // Both dial at once: the second one lands in the call of the first.
    const first = await calls.startCall("alice", { roomId: "room-alice-bob", device: A });
    const second = await calls.startCall("bob", { roomId: "room-alice-bob", device: B });
    assert.equal(second.call.id, first.call.id);
    assert.equal(second.call.state, "active");
    // A side that vanished does not hold the line for ever.
    await sql`update calls set caller_seen = now() - interval '2 minutes' where id = ${first.call.id}`;
    assert.equal((await calls.followCall("bob", query({ id: first.call.id, device: B, state: "active" }), signal)).call.reason, "lost");
    await new Promise((go) => setTimeout(go, 20));
    assert.ok(notes.some(([from, text]) => from === "alice" && /^📹 Видеозвонок, 0:0\d$/.test(text)), JSON.stringify(notes));
    assert.ok(notes.some(([, text]) => text === "📞 Звонок: абонент занят"));
    assert.ok(pushed.some(([to, what]) => to === "bob" && what === id));

    // The servers are asked for once: a second call does not wait for the relay again.
    await sql`insert into call_relay (id, kind, address, secret) values (1, 'turn', 'turn.example.com:3478', 'sealed')`;
    assert.equal((await calls.iceServers("alice")).length, 1, "kept from the first call");
    calls.forgetRelay();
    assert.equal((await calls.iceServers("alice")).length, 2, "a new relay is taken at once");

    const turn = await calls.relayServers({ kind: "turn", address: "turn.example.com:3478", secret: "0123456789abcdef" }, "alice");
    assert.equal(turn[0].credential, crypto.createHmac("sha1", "0123456789abcdef").update(turn[0].username).digest("base64"));
  } finally { await db.close(); }
});
