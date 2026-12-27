import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("cloud keeps long histories, refuses destructive saves and persists the provider finish reason", async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DATA_DIR = "memory";
  process.env.VITE_AUTH_ENABLED = "true";
  process.env.BETTER_AUTH_URL = "http://localhost:8080";
  const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { auth } = await vite.ssrLoadModule("/src/lib/auth/server.ts");
    const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
    const { asCloudChat, dropCloudChats, finishCloudReply, persistCloudChat } = await vite.ssrLoadModule("/src/lib/ai/cloud.ts");
    const { normalizeSse, streamFromText } = await vite.ssrLoadModule("/src/lib/ai/proxy.server.ts");
    const { replyHitLimit } = await vite.ssrLoadModule("/src/lib/ai/reply-limit.ts");
    const ctx = await auth.$context;
    const owner = await ctx.internalAdapter.createUser({ name: "Test", email: "cloud-test@example.test" });
    const other = await ctx.internalAdapter.createUser({ name: "Other", email: "cloud-other@example.test" });
    const sql = await getSql();
    const now = Date.now();
    const chat = asCloudChat({
      id: "test-long-chat",
      title: "Long chat",
      createdAt: now - 60_000,
      updatedAt: now,
      messages: Array.from({ length: 122 }, (_, index) => ({
        id: `message-${index}`,
        role: index % 2 ? "assistant" : "user",
        content: `Text ${index} 🚀`,
        ...(index === 0 ? { reactions: ["wow", "wow", "fake", "heart"] } : {}),
        ...(index === 121 ? { replyToUserId: "message-120" } : {}),
        createdAt: now - 50_000 + index,
      })),
    });
    assert.equal(chat.messages.length, 122, "validator retains turns older than 80");
    assert.deepEqual(await persistCloudChat(owner.id, chat), { ok: true });
    async function stored() {
      const [row] = await sql`select messages from saved_chats where id = ${chat.id} and user_id = ${owner.id}`;
      return typeof row.messages === "string" ? JSON.parse(row.messages) : row.messages;
    }
    const initial = await stored();
    assert.equal(initial.length, 122);
    assert.equal(initial[0].content, "Text 0 🚀");
    assert.deepEqual(initial[0].reactions, ["heart", "wow"]);
    const tooManyBytes = { ...chat, updatedAt: now + 100, messages: [...chat.messages,
      ...Array.from({ length: 5 }, (_, index) => ({ id: `oversized-${index}`, role: "user", content: "Ж".repeat(400_000), createdAt: now }))] };
    assert.deepEqual(await persistCloudChat(owner.id, tooManyBytes), { ok: false, reason: "size" });
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now - 1, messages: [] }), { ok: false, reason: "stale" });
    assert.deepEqual(await persistCloudChat(other.id, { ...chat, updatedAt: now + 200, messages: [] }), { ok: false, reason: "stale" });
    assert.deepEqual(await stored(), initial);
    await finishCloudReply(owner.id, chat.id, "message-121", {
      content: "More detail…", truncated: true, sync: 2_000_000_000, unread: false,
    });
    const finished = await stored();
    assert.equal(finished.length, 122);
    assert.equal(finished.at(-1).truncated, true);

    await finishCloudReply(owner.id, chat.id, "message-121", { content: "Nice work.", modelReaction: "thumbs", sync: 2_000_000_001, unread: false });
    const reacted = (await stored()).at(-1);
    assert.equal(reacted.modelReaction, "thumbs");
    assert.equal(reacted.replyToUserId, "message-120");

    await finishCloudReply(owner.id, chat.id, "message-121", { content: "", discardEmpty: true, unread: false });
    assert.equal((await stored()).at(-1).content, "Nice work.", "transient cleanup cannot erase a completed response");
    const voice = { name: "voice.ogg", kind: "audio", mime: "audio/ogg", id: "voice-file-test", url: "/api/disk/abcdefghijklmnopqrstu", size: 1432 };
    await finishCloudReply(owner.id, chat.id, "message-121", { content: "Nice work.", files: [voice], sync: 2_000_000_002, unread: false });
    const voiceBefore = await stored();
    assert.deepEqual(voiceBefore.at(-1).files, [voice]);
    const staleVoiceTab = { ...chat, updatedAt: now + 30_000, messages: voiceBefore.map(message => message.id === "message-121" ? { ...message, files: undefined } : message) };
    assert.deepEqual(await persistCloudChat(owner.id, staleVoiceTab), { ok: true });
    assert.deepEqual((await stored()).at(-1).files, [voice], "same-reply tab updates cannot erase finished voice");
    await finishCloudReply(other.id, chat.id, "message-121", { content: "Wrong user", files: [voice], sync: 2_000_000_003 });
    assert.equal((await stored()).at(-1).content, "Nice work.", "another owner cannot change the reply");
    await finishCloudReply(owner.id, chat.id, "message-121", { content: "Changed answer.", sync: 2_000_000_004 });
    assert.equal((await stored()).at(-1).files, undefined, "changed reply cannot retain previous speech");
    const inserted = { ...chat, updatedAt: now + 60_000, messages: [
      ...await stored(),
      { id: "waiting-user", role: "user", content: "Try the next question", createdAt: now },
      { id: "waiting-reply", replyToUserId: "waiting-user", role: "assistant", content: "", reasoning: "Partial trace", live: true, createdAt: now + 1 },
    ] };
    assert.deepEqual(await persistCloudChat(owner.id, inserted), { ok: true });
    await finishCloudReply(owner.id, chat.id, "waiting-reply", { content: "", discardEmpty: true, sync: 2_000_000_000, unread: false });
    assert.equal((await stored()).at(-1).id, "waiting-user", "only the blank attempt is removed from cloud history");

    // Another device deletes one message and later the whole conversation: an old copy brings back neither.
    const all = await stored();
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now + 90_000, messages: all.slice(0, -1), gone: ["waiting-user"] }), { ok: true });
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now + 95_000, messages: all }), { ok: true });
    assert.equal((await stored()).some((item) => item.id === "waiting-user"), false);
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now + 96_000, messages: [{ id: "only-new", role: "user", content: "From a late device", createdAt: now + 5 }] }), { ok: true });
    assert.equal((await stored()).length, all.length, "a copy without the history adds its message and erases nothing");
    await dropCloudChats(owner.id, chat.id);
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now + 99_000 }), { ok: false, reason: "gone" });
    assert.deepEqual(await persistCloudChat(owner.id, { ...chat, updatedAt: now + 99_000 }, { restore: true }), { ok: true });

    const stubSink = () => ({ publicFailure: "", text: "", reason: "", error: "", imageUrl: "", truncated: false });
    const finish = { choices: [{ finish_reason: "length" }] };
    const encode = (part) => new TextEncoder().encode(part);
    const jsonLine = "data: " + JSON.stringify(finish);
    const mockSse = new ReadableStream({ start(controller) {
      controller.enqueue(encode('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
      controller.enqueue(encode(jsonLine.slice(0, 19)));
      controller.enqueue(encode(jsonLine.slice(19))); // final metadata without a newline
      controller.close();
    } });
    const sseSink = stubSink();
    const wire = await new Response(normalizeSse(mockSse, undefined, undefined, sseSink)).text();
    assert.ok(wire.indexOf("event: meta") > wire.indexOf("event: delta"));
    assert.ok(wire.indexOf("event: meta") < wire.indexOf("event: done"));
    assert.equal(sseSink.truncated, true);
    const jsonSink = stubSink();
    const json = await new Response(streamFromText("Partial", undefined, "", jsonSink, replyHitLimit(finish))).text();
    assert.match(json, /event: meta\ndata: \{"truncated":true\}/);
    assert.equal(jsonSink.truncated, true);
    assert.equal(replyHitLimit({ choices: [{ finish_reason: "stop" }] }), false);
    assert.equal(replyHitLimit({ choices: [{ finish_reason: "tool_calls" }] }), false);
  } finally {
    await vite.close();
  }
});
