import assert from "node:assert/strict";
import { createServer } from "vite";

/** Conversations with the AI and the keys of outside services: what lies in the database and what the site reads out of it. */
delete process.env.DATABASE_URL;
process.env.PGLITE_DATA_DIR = "memory";
process.env.BETTER_AUTH_URL = "http://localhost:8080";
process.env.BETTER_AUTH_SECRET = "ai-seal-test-secret-ai-seal-test-secret";
delete process.env.VVVION_CHAT_KEY;
process.env.VVVION_SEAL_NOW = "1";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const cloud = await vite.ssrLoadModule("/src/lib/ai/cloud.ts");
  const mobile = await vite.ssrLoadModule("/src/lib/mobile/ai.server.ts");
  const work = await vite.ssrLoadModule("/src/lib/seal/seal-work.server.ts");
  const secrets = await vite.ssrLoadModule("/src/lib/seal/secrets-work.server.ts");
  const seal = await vite.ssrLoadModule("/src/lib/seal/seal.server.ts");
  const { getSql } = await vite.ssrLoadModule("/src/lib/db.ts");
  const sql = await getSql();
  await sql`insert into "user" (id, name, email, "emailVerified") values ('sa', 'A', 'sa@example.test', true)`;
  const said = (id, role, content, extra = {}) => ({ id, role, content, createdAt: 1_000, ...extra });
  const chat = (id, title, messages, at) => cloud.asCloudChat({ id, title, createdAt: 1_000, updatedAt: at, messages });
  const raw = async (id) => (await sql`select title, messages #>> '{}' as messages from saved_chats where id = ${id}`)[0];

  await cloud.persistCloudChat("sa", chat("chat-old-1", "Старый разговор", [said("message-1", "user", "Секрет до ключа")], 2_000));
  assert.match((await raw("chat-old-1")).messages, /Секрет до ключа/);
  process.env.VVVION_CHAT_KEY = "cd".repeat(32);
  seal.forgetKeys();

  assert.equal((await cloud.persistCloudChat("sa", chat("chat-new-1", "Рецепт пирога", [said("message-1", "user", "Как испечь пирог?"), said("message-2", "assistant", "", { live: true, model: "x" })], 3_000))).ok, true);
  let row = await raw("chat-new-1");
  assert.ok(row.title.startsWith("vvs1.") && row.messages.startsWith("vvs1."), "nothing of the talk is open");
  await cloud.finishCloudReply("sa", "chat-new-1", "message-2", { content: "Нужны яблоки", unread: false });
  const started = await cloud.startCloudReply("sa", "chat-new-1", "А сколько?");
  assert.equal(started.state, "ready");
  assert.deepEqual(started.history.map((item) => item.content), ["Как испечь пирог?", "Нужны яблоки", "А сколько?"]);
  // Another device adds its own message to the same talk.
  await cloud.persistCloudChat("sa", chat("chat-new-1", "Рецепт пирога", [said("message-1", "user", "Как испечь пирог?"), said("message-9", "user", "С планшета")], 9_000_000_000_000));

  const list = await mobile.aiChats("sa");
  assert.deepEqual(list.chats.map((item) => item.title).sort(), ["Рецепт пирога", "Старый разговор"]);
  const open = await mobile.aiChat("sa", new URLSearchParams({ id: "chat-new-1" }));
  assert.ok(JSON.stringify(open).includes("С планшета") && JSON.stringify(open).includes("Нужны яблоки"));
  await mobile.aiAct("sa", { action: "rename", chatId: "chat-new-1", title: "Шарлотка" });
  row = await raw("chat-new-1");
  assert.ok(row.title.startsWith("vvs1."));

  // The old ones are sealed by the work of the administrator.
  assert.equal((await work.sealState()).messages.open, 1);
  await work.startSeal("cdcdcd");
  for (let n = 0; n < 100 && (await work.sealState()).state === "running"; n++) await new Promise((next) => setTimeout(next, 100));
  const state = await work.sealState();
  assert.deepEqual([state.state, state.messages.open], ["done", 0]);
  assert.equal((await mobile.aiChats("sa")).chats.find((item) => item.id === "chat-old-1").preview, "Секрет до ключа");

  // The wrong key: words are not shown and never written over.
  const before = (await raw("chat-old-1")).messages;
  process.env.VVVION_CHAT_KEY = "ef".repeat(32);
  seal.forgetKeys();
  assert.match((await mobile.aiChats("sa")).chats.find((item) => item.id === "chat-old-1").preview, /зашифровано/);
  await assert.rejects(cloud.persistCloudChat("sa", chat("chat-old-1", "Другое", [said("message-5", "user", "Поверх")], 9_100_000_000_000)));
  assert.equal((await raw("chat-old-1")).messages, before);
  process.env.VVVION_CHAT_KEY = "cd".repeat(32);
  seal.forgetKeys();

  // Keys of services: sealed in the table, plain for the site, and back again on request.
  await sql`insert into catalog_models (name, base_url, api_key) values ('sealed-model', 'https://api.example.test/v1', 'sk-very-secret')`;
  await sql`insert into voice_engines (id, enabled, api_key) values ('fish', true, 'fish-key'), ('qwen', false, '')`;
  const lies = async () => (await sql`select left(api_key, 5) || '|' as start, api_key from catalog_models where name = 'sealed-model'`)[0];
  assert.equal(await secrets.lockSecrets(1_000), 0, "a fresh version waits: it may still be rolled back");
  assert.equal(await secrets.lockSecrets(3_600_000), 2);
  assert.deepEqual(await lies(), { start: "vvk1.|", api_key: "sk-very-secret" });
  assert.equal(await secrets.lockSecrets(3_600_000), 0);
  assert.deepEqual(await secrets.secretState(), { sealed: 2, open: 0 });
  process.env.VVVION_CHAT_KEY_OLD = "cd".repeat(32);
  process.env.VVVION_CHAT_KEY = "ef".repeat(32);
  assert.equal((await lies()).api_key, "sk-very-secret");
  assert.equal(await secrets.lockSecrets(3_600_000), 2, "a new master key takes them over");
  process.env.VVVION_SECRETS_OPEN = "1";
  assert.equal(await secrets.lockSecrets(0), 2);
  assert.equal((await lies()).start, "sk-ve|");
  console.log("AI talks and service keys: sealed, read, joined, searched for a wrong key and opened back.");
} finally {
  await vite.close();
}
