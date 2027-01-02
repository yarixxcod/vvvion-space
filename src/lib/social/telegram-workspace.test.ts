import { test, after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { commandOf, privateActor, safeBotError } from "./telegram-core.ts";
import { sealBotToken, openBotToken } from "./telegram-secret.server.ts";
const pg = new PGlite();
const sql: any = Object.assign(
  async (parts: TemplateStringsArray, ...values: unknown[]) =>
    pg
      .query(
        parts.reduce((s, p, i) => s + (i ? "$" + i : "") + p, ""),
        values,
      )
      .then((r) => r.rows),
  { query: async (s: string, v?: unknown[]) => pg.query(s, v).then((r) => r.rows) },
);
const root = process.cwd();
const state = globalThis as any;
state.__tgSql = sql;
state.__tgTx = async (fn: any) =>
  pg.transaction(async (tx) =>
    fn(
      Object.assign(
        async (parts: TemplateStringsArray, ...values: unknown[]) =>
          tx
            .query(
              parts.reduce((s, p, i) => s + (i ? "$" + i : "") + p, ""),
              values,
            )
            .then((r) => r.rows),
        { query: async (s: string, v?: unknown[]) => tx.query(s, v).then((r) => r.rows) },
      ),
    ),
  );
state.__tgCalls = 0;
const TASK = "0123abcd-0123-4123-8123-0123456789ab";
const job: any = { id: TASK, chatId: "chat-1", messageId: "m", title: "Сравни", status: "waiting", plan: [], steps: [], result: "", error: "", images: [], files: [], sources: [], next: ["Добавь цены"], canResume: false, tokens: 0, rev: 1, createdAt: 0, finishedAt: null, question: null };
const jobs = { created: [] as any[], answers: [] as any[], asks: new Map<number, string>() };
state.__tgTasks = {
  create: async (input: any) => { jobs.created.push(input); return { id: TASK }; },
  read: async (user: string, id: string) => (user === "alice" && id === TASK ? job : null),
  answer: async (user: string, id: string, answer: any) => { jobs.answers.push([user, id, answer]); return true; },
  stop: async (user: string) => user === "alice",
  waiting: async (user: string, message: number) => (user === "alice" && jobs.asks.has(message) ? job : null),
  remember: async (id: string, message: number) => { jobs.asks.set(message, id); },
};
registerHooks({
  resolve(specifier, context, next) {
    const mocks: Record<string, string> = {
      "@/lib/db":
        "export const getSql=async()=>globalThis.__tgSql;export const withTransaction=fn=>globalThis.__tgTx(fn);",
      "@/lib/social/mega": 'export const storeMegaBytes=async()=>({name:"test"});',
      "@/lib/social/mega-plan": "export const entryName=v=>v;",
      "@/lib/social/access":
        'export const loadAccess=async id=>{const [r]=await globalThis.__tgSql.query("select role,banned_at from members where user_id=$1",[id]);return {role:r?.role||"member",banned:!!r?.banned_at};};export const assertModelEntitlement=async()=>({});export const assertActive=async id=>{const a=await loadAccess(id);if(a.banned)throw new Error("Аккаунт заблокирован");if(globalThis.__tgPaused)throw new Error("Аккаунт временно ограничен");return a;};',
      "@/lib/ai/telegram-chat.server":
        'export const completeTelegramChat=async(id,model,history,options)=>{globalThis.__tgCalls++;globalThis.__tgAsked={text:history.at(-1).content,image:options?.image};if(globalThis.__tgFail)throw new Error("Провайдер недоступен");options?.onStep?.({tool:"web_search",detail:"тест"});return "Ответ **"+history.at(-1).content+"**";};',
      "@/lib/ai/transcribe.server": 'export const transcribeVoice=async()=>({text:"Сказано голосом"});',
      "@/lib/social/limits": "export const enforceDailyLimit=async()=>({blocked:false});",
      "@/lib/ai/tasks/run.server": "const t=globalThis.__tgTasks;export const createTask=a=>t.create(a),readTask=(u,i)=>t.read(u,i),answerTask=(u,i,a)=>t.answer(u,i,a),stopTask=(u,i)=>t.stop(u,i),resumeTask=async()=>({ok:true}),waitingTask=(u,m)=>t.waiting(u,m),rememberAsk=(u,i,m)=>t.remember(i,m),listTasks=async()=>[];",
    };
    if (mocks[specifier])
      return {
        url: "data:text/javascript," + encodeURIComponent(mocks[specifier]),
        shortCircuit: true,
      };
    if (specifier.startsWith("@/"))
      return next(pathToFileURL(root + "/src/" + specifier.slice(2) + ".ts").href, context);
    return next(specifier, context);
  },
});
await pg.exec(`create table "user"(id text primary key,name text);insert into "user" values('alice','Alice'),('bob','Bob');
create table members(user_id text primary key,role text default 'member',banned_at timestamptz);insert into members(user_id) values('alice'),('bob');
create table saved_chats(id text primary key,user_id text,title text,messages jsonb,unread boolean default false,created_at timestamptz,updated_at timestamptz);
create table catalog_models(name text primary key,display_name text);insert into catalog_models values('model-a','Model A');
create table wallets(user_id text,balance int);insert into wallets values('alice',1000);
create table wallet_transfers(id text,from_id text,to_id text,amount int,note text,created_at timestamptz default now());
create table user_handles(user_id text,handle text);insert into user_handles values('alice','nova_fox');`);
await pg.exec(readFileSync("migrations/0026_telegram.sql", "utf8"));
await pg.exec(readFileSync("migrations/0054_telegram_workspace.sql", "utf8"));
process.env.TELEGRAM_TOKEN_KEY = "isolated-test-encryption-key";
const token = "123456789:abcdefghijklmnopqrstuvwxyz123456";
await sql.query("insert into telegram_bot(id,token,username,secret) values(1,$1,$2,$3)", [
  sealBotToken(token),
  "test_bot",
  "test-secret",
]);
await sql.query("insert into telegram_links(user_id,chat_id,username) values($1,$2,$3)", [
  "alice",
  "123",
  "alice",
]);
const sent: any[] = [];
let webhook = "https://vvvion.space/api/telegram";
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input: any, init: any) => {
  const url = String(input);
  if (url.startsWith("https://api.telegram.org/file/bot" + token + "/")) return new Response(new Uint8Array([1, 2, 3]));
  assert.ok(url.startsWith("https://api.telegram.org/bot" + token + "/"));
  const method = url.split("/").at(-1);
  const body = JSON.parse(init.body);
  sent.push({ method, body });
  return Response.json({
    ok: true,
    result:
      method === "getMe"
        ? { username: "test_bot", is_bot: true }
        : method === "getWebhookInfo"
          ? { url: webhook, pending_update_count: 0 }
          : method === "getFile" ? { file_path: "voice/1.ogg", file_size: 3 }
          : method === "sendMessage" || method === "editMessageText" ? { message_id: body.message_id ?? 1000 + sent.length }
          : true,
  });
};
const { handleTelegram: receive, telegramIdle, diagnoseBot, repairBot } = await import("./telegram.server.ts");
const handleTelegram = async (request: Request) => {
  const response = await receive(request);
  await telegramIdle();
  return response;
};
const { workspaceAction } = await import("./telegram-workspace.server.ts");
const request = (update: unknown, secret = "test-secret") =>
  new Request("https://vvvion.space/api/telegram", {
    method: "POST",
    headers: { "x-telegram-bot-api-secret-token": secret },
    body: JSON.stringify(update),
  });
const message = (id: number, text: string, extra = {}) => ({
  update_id: id,
  message: {
    chat: { id: 123, type: "private" },
    from: { id: 123, username: "alice" },
    text,
    ...extra,
  },
});
after(async () => {
  globalThis.fetch = originalFetch;
  await pg.close();
});
test("protocol helpers, unicode and secret encryption", () => {
  assert.deepEqual(commandOf("/models@Test_Bot"), { name: "models", arg: "" });
  assert.equal(commandOf("hello"), null);
  assert.equal(privateActor({ id: 123, type: "group" }, { id: 123 }), false);
  assert.equal(privateActor({ id: 123, type: "private" }, { id: 456 }), false);
  const sealed = sealBotToken(token);
  assert.ok(!sealed.includes(token));
  assert.equal(openBotToken(sealed), token);
  assert.equal(openBotToken(token), token);
  assert.throws(() => openBotToken(sealed.slice(0, -2) + "AA"));
  assert.ok(!safeBotError(new Error("failure " + token)).includes(token));
});
test("forged webhook and actor are rejected before any effect", async () => {
  const n = sent.length;
  assert.equal((await handleTelegram(request(message(1, "/menu"), "wrong"))).status, 404);
  await handleTelegram(request(message(2, "/menu", { from: { id: 999 } })));
  assert.equal(sent.length, n);
});
test("a repeated update does not duplicate an action", async () => {
  await handleTelegram(request(message(3, "/menu")));
  const n = sent.length;
  await handleTelegram(request(message(3, "/menu")));
  assert.equal(sent.length, n);
});
test("models and AI conversation use the same saved_chats owner", async () => {
  const [{ key }] = await sql.query("select md5(name) as key from catalog_models");
  await workspaceAction(token, "123", "alice", "model:" + key);
  assert.match(sent.at(-1).body.text, /^Выбрана Model A\./);
  assert.ok(!sent.at(-1).body.text.includes("model-a"));
  const [picked] = await sql.query("select model from telegram_sessions where user_id='alice'");
  assert.equal(picked.model, "model-a");
  await handleTelegram(request(message(4, "Привет")));
  assert.equal(state.__tgCalls, 1);
  const rows = await sql.query("select user_id,messages from saved_chats");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, "alice");
  assert.equal((rows[0].messages as any[]).length, 2);
  await handleTelegram(request(message(4, "Привет")));
  assert.equal(state.__tgCalls, 1);
  assert.ok(sent.some((r) => r.method === "sendMessage" && r.body.text === "Ответ <b>Привет</b>" && r.body.parse_mode === "HTML"));
});
test("foreign chat continuation and admin command are isolated", async () => {
  await sql.query(
    "insert into saved_chats values('foreign-chat','bob','Private','[]',false,now(),now())",
  );
  await workspaceAction(token, "123", "alice", "chat:foreign-chat");
  const [s] = await sql.query("select chat_id from telegram_sessions where user_id='alice'");
  assert.notEqual(s.chat_id, "foreign-chat");
  await workspaceAction(token, "123", "alice", "admin");
  assert.match(sent.at(-1).body.text, /администраторам/);
});
test("blocked callbacks cannot accept requests or use AI", async () => {
  await sql.query("update members set banned_at=now() where user_id='alice'");
  const calls = state.__tgCalls;
  await handleTelegram(
    request({
      update_id: 5,
      callback_query: {
        id: "q",
        from: { id: 123 },
        message: { chat: { id: 123, type: "private" } },
        data: "go:ai",
      },
    }),
  );
  assert.equal(state.__tgCalls, calls);
  assert.equal(sent.at(-1).method, "answerCallbackQuery");
  await sql.query("update members set banned_at=null where user_id='alice'");
});

test("busy sessions cannot fork a conversation and provider errors release the lease", async () => {
  await sql.query(
    "update telegram_sessions set busy_until=now()+interval '1 minute' where user_id='alice'",
  );
  const before = await sql.query("select chat_id from telegram_sessions where user_id='alice'");
  await workspaceAction(token, "123", "alice", "new");
  const after = await sql.query("select chat_id from telegram_sessions where user_id='alice'");
  assert.equal(before[0].chat_id, after[0].chat_id);
  assert.match(sent.at(-1).body.text, /Дождитесь/);
  await sql.query(
    "update telegram_sessions set busy_until=now()-interval '1 second' where user_id='alice'",
  );
  state.__tgFail = true;
  await handleTelegram(request(message(41, "Сбой провайдера")));
  state.__tgFail = false;
  const [lease] = await sql.query(
    "select busy_until<=now() as released from telegram_sessions where user_id='alice'",
  );
  assert.equal(lease.released, true);
  assert.match(sent.at(-1).body.text, /недоступен/);
});
const press = (id: number, data: string, extra = {}) => request({ update_id: id, callback_query: { id: "q" + id, from: { id: 123 }, message: { message_id: 77, chat: { id: 123, type: "private" }, ...extra }, data } });
test("the agent takes a job from the bot, and the dialogue stays shared with the site", async () => {
  await pg.exec(readFileSync("migrations/0075_telegram_digest.sql", "utf8"));
  await handleTelegram(request(message(50, "/agent Собери отчёт о кофейнях")));
  const made = jobs.created.at(-1);
  assert.equal(made.goal, "Собери отчёт о кофейнях");
  assert.equal(made.userId, "alice");
  assert.equal(made.options.telegram.chat, "123");
  assert.ok(made.options.telegram.message > 0);
  const [row] = await sql.query("select messages from saved_chats where id = $1", [made.chatId]);
  assert.equal((row.messages as any[]).at(-1).taskId, TASK);
  assert.equal((row.messages as any[]).at(-1).id, made.messageId);
  // a request with several kinds of work starts the agent without a command
  await handleTelegram(request(message(51, "Сравни два тарифа и сделай подробный отчёт")));
  assert.equal(jobs.created.length, 2);
  // the form of /draw without words waits for a reply
  await handleTelegram(request(message(52, "/draw")));
  const ask = sent.at(-1).body;
  assert.equal(ask.reply_markup.force_reply, true);
  await handleTelegram(request(message(53, "Кот в шляпе", { reply_to_message: { message_id: 5, text: ask.text, from: { is_bot: true } } })));
  assert.equal(jobs.created.at(-1).goal, "Нарисуй: Кот в шляпе");
});
test("job buttons answer only the question they were made for, and only for its owner", async () => {
  const { tellTask } = await import("./telegram-agent.server.ts");
  job.question = { id: "call-1", kind: "image_model", prompt: "кот <b>", options: [{ id: "one", label: "Модель Один" }, { id: "two", label: "Модель Два" }] };
  await tellTask("alice", job);
  const form = sent.at(-1).body;
  assert.match(form.text, /кот &lt;b&gt;/);
  const second = form.reply_markup.inline_keyboard[1][0].callback_data;
  assert.ok(second.length <= 64);
  await handleTelegram(press(60, second));
  assert.deepEqual(jobs.answers.at(-1), ["alice", TASK, { questionId: "call-1", choice: "two" }]);
  job.question = { id: "call-2", kind: "approve", tool: "calendar_create", lines: ["Созвон", "2026-12-26T15:00"] };
  const n = jobs.answers.length;
  await handleTelegram(press(61, second));
  assert.equal(jobs.answers.length, n, "an old button is dead");
  assert.match(sent.at(-1).body.text, /уже ответили/);
  await sql.query("insert into telegram_links(user_id,chat_id,username) values('bob','999','bob') on conflict do nothing");
  await handleTelegram(request({ update_id: 62, callback_query: { id: "q", from: { id: 999 }, message: { message_id: 1, chat: { id: 999, type: "private" } }, data: second } }));
  assert.equal(jobs.answers.length, n);
  await sql.query("delete from telegram_links where user_id='bob'");
  job.question = { id: "call-3", kind: "ask", title: "Какой район?", options: ["Медеуский"] };
  await tellTask("alice", job);
  const [asked] = jobs.asks.keys();
  await handleTelegram(request(message(63, "Любой", { reply_to_message: { message_id: asked, text: "x", from: { is_bot: true } } })));
  assert.deepEqual(jobs.answers.at(-1), ["alice", TASK, { questionId: "call-3", text: "Любой" }]);
});
test("a finished job arrives with its text, files stay private", async () => {
  const { tellTask } = await import("./telegram-agent.server.ts");
  Object.assign(job, { status: "done", question: null, result: "# Итог\n\nЛучший — **первый**", finishedAt: 1000 });
  await tellTask("alice", job, { chat: "123", message: 42 });
  assert.equal(sent.at(-2).method, "editMessageText");
  assert.equal(sent.at(-2).body.message_id, 42);
  assert.match(sent.at(-1).body.text, /<b>Итог<\/b>[\s\S]*<b>первый<\/b>/);
  await handleTelegram(press(64, sent.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data));
  assert.equal(state.__tgAsked.text, "Добавь цены");
  const before = sent.length;
  await tellTask("bob", job);
  assert.equal(sent.length, before, "nobody unlinked is written to");
});
test("voice and photos go to the model, a photo for the disk does not", async () => {
  await sql.query("update telegram_sessions set ai_enabled=true, busy_until=now()-interval '1 second' where user_id='alice'");
  await handleTelegram(request(message(70, "", { voice: { file_id: "voice-file-1", file_size: 3, mime_type: "audio/ogg" } })));
  assert.equal(state.__tgAsked.text, "Сказано голосом");
  await handleTelegram(request(message(71, "", { caption: "Что это?", photo: [{ file_id: "photo-file-1", file_size: 3 }] })));
  assert.equal(state.__tgAsked.text, "Что это?");
  assert.match(state.__tgAsked.image, /^data:image\/jpeg;base64,/);
  await pg.exec("create table if not exists mega_entries(user_id text,parent_id text,name text,kind text,status text,created_at timestamptz default now(),bytes bigint default 0,expect bigint default 0)");
  const calls = state.__tgCalls;
  await handleTelegram(request(message(72, "", { caption: "на диск", photo: [{ file_id: "photo-file-1", file_size: 3 }] })));
  assert.equal(state.__tgCalls, calls);
  assert.match(sent.at(-1).body.text, /На мегадиске/);
});
test("another photo is kept though Telegram calls them all alike; the same one is not stored twice; a paused account does nothing", async () => {
  const photo = (id: number, size: number) => handleTelegram(request(message(id, "", { caption: "на диск", photo: [{ file_id: "photo-file-1", file_size: size }] })));
  await pg.exec("insert into mega_entries(user_id,name,kind,status,bytes,expect) values('alice','Фото.jpg','file','ok',500,500)");
  await photo(73, 700);
  assert.match(sent.at(-1).body.text, /^На мегадиске/);
  await photo(74, 500);
  assert.match(sent.at(-1).body.text, /^Уже на мегадиске/);
  state.__tgPaused = true;
  await handleTelegram(request(message(75, "/say Bob привет")));
  state.__tgPaused = false;
  assert.match(sent.at(-1).body.text, /временно ограничен/);
});
test("a menu page replaces the previous one, an answer of the model does not disappear", async () => {
  await handleTelegram(press(80, "go:circle"));
  assert.equal(sent.at(-1).method, "editMessageText");
  assert.equal(sent.at(-1).body.message_id, 77);
  await handleTelegram(press(81, "go:models", { reply_markup: { inline_keyboard: [[{ url: "https://vvvion.space/?chat=1" }]] } }));
  assert.equal(sent.at(-1).method, "sendMessage");
});
test("bank and file reads stay scoped and never mint or spend money", async () => {
  await pg.exec(`create table disk_files(user_id text,name text,bytes int,created_at timestamptz default now());
 create table if not exists mega_entries(user_id text,parent_id text,name text,kind text,status text,created_at timestamptz default now(),bytes bigint default 0,expect bigint default 0);
 insert into disk_files values('alice','mine.txt',1024,now()),('bob','private-bob.txt',10,now());
 insert into mega_entries (user_id,parent_id,name,kind,status,created_at) values('alice',null,'My folder','folder','ok',now()),('bob',null,'Bob secret','folder','ok',now());`);
  await workspaceAction(token, "123", "alice", "files");
  assert.match(sent.at(-1).body.text, /mine.txt/);
  assert.ok(!sent.at(-1).body.text.includes("Bob"));
  await workspaceAction(token, "123", "alice", "bank");
  const [wallet] = await sql.query("select balance from wallets where user_id='alice'");
  assert.equal(wallet.balance, 1000);
  assert.equal((await sql.query("select * from wallet_transfers")).length, 0);
});
test("one-time account code is consumed once and cannot relink another person", async () => {
  await sql.query(
    "insert into telegram_codes values('abcdefghjk','bob',now()+interval '15 minutes')",
  );
  await handleTelegram(request(message(6, "/start abcdefghjk")));
  await handleTelegram(
    request(
      message(7, "/start abcdefghjk", { chat: { id: 456, type: "private" }, from: { id: 456 } }),
    ),
  );
  const links = await sql.query("select chat_id from telegram_links where user_id='bob'");
  assert.equal(links[0].chat_id, "123");
  assert.equal((await sql.query("select * from telegram_codes")).length, 0);
});
test("diagnostics never expose token and repair installs the menu", async () => {
  const d = await diagnoseBot();
  assert.equal(d.webhookReady, true);
  assert.ok(!JSON.stringify(d).includes(token));
  await repairBot();
  assert.ok(
    sent.some(
      (r) =>
        r.method === "setMyCommands" && r.body.commands.some((c: any) => c.command === "models"),
    ),
  );
  webhook = "";
  assert.equal((await diagnoseBot()).webhookReady, false);
});
