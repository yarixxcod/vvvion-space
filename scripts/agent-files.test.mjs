import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import ts from "typescript";
import { verifySavedArtifacts } from "../src/lib/ai/artifact-verification.ts";
import { documentText } from "../src/lib/files/document-text.ts";
import * as documentKind from "../src/lib/files/document-kind.ts";
import * as readable from "../src/lib/files/readable.ts";
import * as make from "../src/lib/files/make/index.ts";
import * as theme from "../src/lib/files/make/theme.ts";
import { PGlite } from "@electric-sql/pglite";
import { createProviderRouter } from "../src/lib/ai/provider-router.ts";
import { runAgentLoop, filesFromAnswer } from "../src/lib/ai/agent-loop.ts";
function load(path, deps = {}) {
  const js = ts.transpileModule(readFileSync(`src/lib/ai/${path}.ts`, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("require", "exports", js)((id) => {
    if (!(id in deps)) throw new Error(`Missing ${id}`);
    return deps[id];
  }, exports);
  return exports;
}


test("a weak model creates a folder, saves, reads and versions a disk file across provider failure", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table "user"(id text primary key); insert into "user" values ('owner'),('other');
 create table disk_accounts(user_id text primary key,bonus_bytes int default 0);
 create table disk_folders(id text primary key,user_id text,name text,unique(user_id,name));
 create table disk_files(id text primary key,user_id text,name text,mime text,bytes int,kind text check(kind in ('image','audio')),data text,folder_id text);
 insert into disk_files values ('old-image','owner','old.png','image/png',3,'image','YWJj',null);
 create table mega_entries(id text,user_id text,name text,parent_id text,kind text,status text,expires_at timestamptz,mime text,bytes int);`);
    await db.exec(readFileSync("migrations/0051_disk_documents.sql", "utf8"));
    await db.exec("create table file_uploads(id text primary key,user_id text,room_id text,name text,mime text,size bigint,received bigint,created_at timestamptz default now())");
    await db.exec(readFileSync("migrations/0135_disk_ai_files.sql", "utf8"));
    assert.equal(
      (await db.query("select kind from disk_files where id='old-image'")).rows[0].kind,
      "image",
    );
    const makeSql = (session) => {
      const sql = async (strings, ...values) =>
        (
          await session.query(
            strings.reduce(
              (text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""),
              "",
            ),
            values,
          )
        ).rows;
      sql.query = async (text, values) => (await session.query(text, values)).rows;
      return sql;
    };
    const sql = makeSql(db);
    const deps = {
      "@/lib/db": {
        getSql: async () => sql,
        withTransaction: (fn) => db.transaction((tx) => fn(makeSql(tx))),
      },
      "@/lib/social/premium": { isPremium: async () => false, PREMIUM_DISK: 0 },
      "@/lib/social/disk": { DISK_BASE: 1024, newId: randomUUID },
      "@/lib/social/mega": {},
    };
    const storage = load("agent-files.server", deps);
    const { prepareDiskTools } = load("disk-tools.server", {
      "node:crypto": { createHash },
      "./artifact-verification.ts": { verifySavedArtifacts },
      ...deps,
      "@/lib/ai/agent-files.server": storage,
      "@/lib/social/kept-artifacts.server": { keepAgentFiles: async () => {} },
      "@/lib/social/access": { assertActive: async (id) => assert.equal(id, "owner") },
      "@/lib/music/tags": {},
      "@/lib/files/document-text": { documentText },
      "@/lib/files/readable": readable,
      "@/lib/ai/make-documents.server": load("make-documents.server", {
        ...deps, "@/lib/ai/agent-files.server": storage, "@/lib/files/make/index": make, "@/lib/files/make/theme": theme,
      }),
    });
    const pack = await prepareDiskTools("owner", "Создай папку и файл, прочитай и измени его", () => {});
    assert.equal(pack.writeRequested, true);
    assert.equal(pack.filesRequested, true);
    const poem = await prepareDiskTools("owner", "Напиши короткое стихотворение про море", () => {});
    assert.equal(poem.writeRequested, false);
    assert.equal(poem.filesRequested, false);
    let step = 0;
    const used = [];
    const targets = [0, 1].map((i) => ({
      url: String(i),
      headers: new Headers(),
      secret: "unit",
      model: "m" + i,
    }));
    const router = createProviderRouter(
      targets,
      async (url, _h, payload) => {
        used.push([url, payload]);
        if (payload.tools)
          return {
            failed: true,
            response: Response.json({ message: "tools unsupported" }, { status: 400 }),
          };
        if (url === "0" && step === 2)
          return { failed: true, response: Response.json({ message: "outage" }, { status: 503 }) };
        let content;
        if (step === 0) content = "Сейчас всё сделаю";
        if (step === 1)
          content = JSON.stringify({
            tool: "create_my_folder",
            arguments: { storage: "disk", name: "Планы" },
          });
        if (step === 2) {
          const folder = (await sql`select id from disk_folders where user_id='owner'`)[0];
          content = JSON.stringify({
            tool: "save_my_text",
            arguments: { storage: "disk", folder_id: folder.id, name: "plan.md", text: "hello" },
          });
        }
        if (step === 3) {
          const file = (await sql`select id from disk_files where kind='file'`)[0];
          content = JSON.stringify({
            tool: "read_my_file",
            arguments: { storage: "disk", id: file.id },
          });
        }
        if (step === 4) {
          const last = payload.messages
            .filter(
              (x) => typeof x.content === "string" && x.content.startsWith("Результат инструмента"),
            )
            .at(-1).content;
          const read = JSON.parse(last.slice(last.indexOf("{")));
          const file = (await sql`select id from disk_files where kind='file'`)[0];
          content = JSON.stringify({
            tool: "write_my_file",
            arguments: { storage: "disk", id: file.id, version: read.version, text: "updated" },
          });
        }
        if (step === 5) content = JSON.stringify({ answer: "Готово" });
        step++;
        return {
          failed: false,
          response: Response.json({
            choices: [{ message: { content } }],
            usage: { total_tokens: 10 },
          }),
        };
      },
      new AbortController().signal,
    );
    const wire = [{ role: "user", content: "Создай папку и файл" }];
    const result = await runAgentLoop({
      wire,
      payload: { model: "alias", tools: pack.tools, stream: false },
      send: (p) => router.send(p),
      invoke: (name, args) => pack.invoke(name, args),
      split: (p) => ({ text: p.choices[0].message.content, reason: "" }),
      calls: () => [],
      usage: (u) => u,
      signal: new AbortController().signal,
      writeRequested: true,
      hasChanges: () => pack.changes().length > 0,
    });
    assert.equal(result.text, "Готово");
    assert.equal(result.usage.total_tokens, 60);
    const files = await sql`select name,data,folder_id from disk_files where kind='file'`;
    assert.equal(files.length, 2);
    assert.deepEqual(files.map((f) => Buffer.from(f.data, "base64").toString()).sort(), [
      "hello",
      "updated",
    ]);
    assert.equal(files[0].folder_id, files[1].folder_id);
    assert.equal(pack.changes().length, 3);
    assert.ok(used.some(([url]) => url === "1"));
    const backup = used.find(([url, p]) => url === "1" && !p.tools)[1];
    assert.ok(
      backup.messages.some((m) => typeof m.content === "string" && m.content.includes("Планы")),
    );
    await sql`insert into disk_folders(id,user_id,name) values('foreignfolder','other','Private')`;
    const denied = JSON.parse(
      await pack.invoke("save_my_text", {
        storage: "disk",
        folder_id: "foreignfolder",
        name: "no.md",
        text: "secret",
      }),
    );
    assert.ok(denied.error);
    const full = JSON.parse(
      await pack.invoke("save_my_text", {
        storage: "disk",
        name: "huge.md",
        text: "a".repeat(2000),
      }),
    );
    assert.match(full.error, /места/);
    const unchanged = await sql`select count(*)::int as total from disk_files`;
    assert.equal(unchanged[0].total, 3);
    const html = await storage.saveAgentText(
      "owner",
      "disk",
      "example.html",
      "<script>alert(1)</script>",
      null,
    );
    const stored = await sql`select mime from disk_files where id = ${html.id}`;
    assert.equal(stored[0].mime, "text/plain;charset=utf-8");
  } finally {
    await db.close();
  }
});

function reply(content, calls = []) {
  return {
    failed: false,
    response: Response.json({
      choices: [{ message: { content, tool_calls: calls }, finish_reason: calls.length ? "tool_calls" : "stop" }],
    }),
  };
}

test("a saved file releases the forced tool call so the model can finish", async () => {
  const seen = [];
  let saved = false;
  const result = await runAgentLoop({
    wire: [{ role: "user", content: "Собери сайт" }],
    payload: { model: "ernie", tool_choice: "required" },
    send: async (payload) => {
      seen.push(payload.tool_choice);
      if (!saved)
        return reply("", [
          { id: "1", type: "function", function: { name: "save_my_text", arguments: "{\"name\":\"index.html\"}" } },
        ]);
      return reply("Сайт сохранён. Откройте index.html.");
    },
    invoke: async () => {
      saved = true;
      return JSON.stringify({ saved: true, name: "index.html" });
    },
    split: (body) => ({ text: body.choices[0].message.content ?? "", reason: "" }),
    calls: (body) =>
      (body.choices[0].message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        args: call.function.arguments,
      })),
    usage: () => undefined,
    signal: new AbortController().signal,
    writeRequested: true,
    filesRequested: true,
    hasChanges: () => saved,
    hasFiles: () => saved,
  });
  assert.deepEqual(seen, ["required", "auto"]);
  assert.equal(result.text, "Сайт сохранён. Откройте index.html.");
});

test("contextual save repairs text-only output into a single note call", async () => {
  let rounds = 0;
  let saved = false;
  const result = await runAgentLoop({
    wire: [
      { role: "user", content: "Приведи научный факт" },
      { role: "assistant", content: "Звук в вакууме не распространяется." },
      { role: "user", content: "Теперь это отдельным файлом" },
    ],
    payload: { model: "fixture" },
    send: async payload => {
      if (++rounds === 1) return reply("Вот текст для заметки.");
      if (saved) return reply("Сохранил заметку.");
      assert.match(payload.messages.at(-1).content, /save_my_text/);
      return { ...reply('{"tool":"save_my_text","arguments":{"name":"Звук.md","text":"Звук в вакууме не распространяется."}}'), plainTools: true };
    },
    invoke: async (name, args) => {
      assert.equal(name, "save_my_text");
      assert.deepEqual(args, { name: "Звук.md", text: "Звук в вакууме не распространяется." });
      saved = true;
      return '{"saved":true,"url":"/api/disk/fixture-note"}';
    },
    split: body => ({ text: body.choices[0].message.content, reason: "" }),
    calls: () => [],
    usage: () => undefined,
    signal: new AbortController().signal,
    writeRequested: true,
    filesRequested: true,
    textFileRequested: true,
    hasChanges: () => saved,
    hasFiles: () => saved,
  });
  assert.equal(rounds, 3);
  assert.equal(result.text, "Сохранил заметку.");
});

test("an exhausted save reports success instead of an unfinished answer", async () => {
  const result = await runAgentLoop({
    wire: [{ role: "user", content: "Собери сайт" }],
    payload: { tool_choice: "required" },
    send: async () =>
      reply("", [
        { id: "1", type: "function", function: { name: "save_my_text", arguments: "{}" } },
      ]),
    invoke: async () => JSON.stringify({ saved: true, name: "index.html" }),
    split: (body) => ({ text: body.choices[0].message.content ?? "", reason: "" }),
    calls: (body) =>
      (body.choices[0].message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        args: call.function.arguments,
      })),
    usage: () => undefined,
    signal: new AbortController().signal,
    writeRequested: true,
    filesRequested: true,
    hasChanges: () => true,
    hasFiles: () => true,
  });
  assert.match(result.text, /^Готово/);
  assert.doesNotMatch(result.text, /не завершила/);
});

test("a clarifying question stops the disk agent instead of a fake failure", async () => {
  let sends = 0;
  const result = await runAgentLoop({
    wire: [{ role: "user", content: "Сделай сайт" }],
    payload: { tool_choice: "required" },
    send: async () => {
      sends += 1;
      return reply("Какой цвет фона сделать?");
    },
    invoke: async () => "{}",
    split: (body) => ({ text: body.choices[0].message.content ?? "", reason: "" }),
    calls: () => [],
    usage: () => undefined,
    signal: new AbortController().signal,
    writeRequested: true,
    filesRequested: true,
    hasChanges: () => false,
    hasFiles: () => false,
  });
  assert.equal(sends, 1);
  assert.equal(result.text, "Какой цвет фона сделать?");
});

test("a site written in the answer is saved instead of a one-file error", async () => {
  const calls = [];
  const html = "<!doctype html><html><title>Кофе</title><body><p>Тёплый свет и тишина</p></body></html>";
  const result = await runAgentLoop({
    wire: [{ role: "user", content: "Собери сайт" }],
    payload: {},
    send: async () => reply("```html\n" + html + "\n```\n```css\nbody{margin:0;background:#1b1410;color:#f3e6d0}\n```"),
    invoke: async (name, args) => {
      calls.push([name, args.folder, args.files.map((file) => file.path)]);
      return JSON.stringify({ files: args.files.map((file) => ({ path: file.path, saved: true, name: file.path, url: "/api/disk/file" })) });
    },
    split: (body) => ({ text: body.choices[0].message.content ?? "", reason: "" }),
    calls: () => [],
    usage: () => undefined,
    signal: new AbortController().signal,
    writeRequested: true,
    filesRequested: true,
    hasChanges: () => calls.length > 0,
    hasFiles: () => calls.length > 0,
  });
  assert.deepEqual(calls[0], ["save_files", "Кофе", ["index.html", "styles.css"]]);
  assert.match(result.text, /сохранён/);
  assert.doesNotMatch(result.text, /один файл|после папки/);
});

test("prose without a page is not turned into files", () => {
  assert.deepEqual(filesFromAnswer("Просто объяснение, без страницы."), []);
  const page = filesFromAnswer("<!doctype html><html><title>Схемы</title><body><p>Необычный сайт по схемам, с крупной типографикой и тёплым фоном.</p></body></html>");
  assert.equal(page[0].path, "index.html");
  const config = "```json\n" + JSON.stringify({ inbounds: [{ type: "hysteria2", listen_port: 443 }], outbounds: [{ type: "direct" }] }).repeat(3) + "\n```";
  assert.deepEqual(filesFromAnswer(config), []);
  const wrapped = "<!doctype html><html><title>200 OK</title><body><pre>" + JSON.stringify({ inbounds: [{ listen_port: 443 }], outbounds: [] }) + "</pre></body></html>";
  assert.deepEqual(filesFromAnswer(wrapped), []);
});


test("a page opened from the chat brings its own folder and nothing of other people", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table disk_folders(id text, user_id text, name text);
 create table disk_files(id text, user_id text, name text, mime text, bytes int, kind text, data text, folder_id text);
 create table mega_entries(id text, user_id text, name text, parent_id text, kind text, status text, mime text, bytes bigint);
 insert into disk_folders values ('folder-1','owner','Залы');
 insert into disk_files values ('page-0001','owner','index.html','text/plain',5,'file','PGgxPg==','folder-1'),('style-001','owner','styles.css','text/plain',5,'file','','folder-1'),
  ('photo-001','owner','a.png','image/png',5,'image','','folder-1'),('deck-0001','owner','a.pdf','application/pdf',5,'file','','folder-1'),('alien-001','other','x.css','text/plain',5,'file','','folder-1'),
  ('alone-001','owner','one.html','text/plain',5,'file','${Buffer.from('<img src="logo.png">').toString("base64")}',null),('logo-0001','owner','logo.png','image/png',5,'image','',null),('other-001','owner','other.css','text/plain',5,'file','',null);
 insert into mega_entries values ('mfolder-1','owner','Сайт',null,'folder','ok',null,0),('mpage-001','owner','index.html','mfolder-1','file','ok','text/html',9),('mstyle-01','owner','s.css','mfolder-1','file','ok','text/css',9);`);
    const sql = async (strings, ...values) => (await db.query(strings.reduce((text, part, i) => text + part + (i < values.length ? `$${i + 1}` : ""), ""), values)).rows;
    const chain = () => ({ middleware() { return this; }, validator() { return this; }, handler: (fn) => fn });
    const code = ts.transpileModule(readFileSync("src/lib/files/documents.fn.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const mocks = { "@tanstack/react-start": { createServerFn: chain }, "node:crypto": { createHash }, "@/lib/auth/middleware": {}, "@/lib/social/access": { assertActive: async () => {} },
      "@/lib/db": { getSql: async () => sql }, "@/lib/social/disk": {}, "@/lib/social/premium": {}, "@/lib/social/mega": {}, "./document-kind": documentKind };
    const exports = {};
    new Function("require", "exports", code)((id) => mocks[id], exports);
    const open = (userId, storage, id) => exports.siteNeighbours({ context: { userId }, data: { storage, id } });
    const names = async (...args) => (await open(...args))?.files.map((file) => file.name);
    assert.deepEqual(await names("owner", "disk", "page-0001"), ["index.html", "a.png", "styles.css"]);
    assert.deepEqual(await names("owner", "disk", "alone-001"), ["one.html", "logo.png"]);
    assert.deepEqual(await names("owner", "mega", "mpage-001"), ["index.html", "s.css"]);
    assert.equal((await open("owner", "disk", "page-0001")).name, "Залы");
    assert.equal(await open("other", "disk", "page-0001"), null);
    assert.equal(await open("owner", "disk", "deck-0001"), null);
  } finally {
    await db.close();
  }
});
