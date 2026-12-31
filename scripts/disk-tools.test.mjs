import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { verifySavedArtifacts } from "../src/lib/ai/artifact-verification.ts";
import { createHash } from "node:crypto";
import { documentText } from "../src/lib/files/document-text.ts";
import { isReadableDocument, READABLE_MAX } from "../src/lib/files/readable.ts";
import { makeDocument } from "../src/lib/files/make/index.ts";

let deps;
const source = readFileSync("src/lib/ai/disk-tools.server.ts", "utf8")
  .replace(/import[\s\S]*?from ["'][^"']+["'];\n/g, "")
  .replace(
    "export async function prepareDiskTools",
    "const { keepAgentFiles, documentText, isReadableDocument, READABLE_MAX, DOCUMENTS_TOOL, saveDocuments, getSql, assertActive, readMegaDownload, peekMegaFile, storeMegaBytes, readTags, createHash, verifySavedArtifacts, agentName, createAgentFolder, saveAgentText } = globalThis.__diskToolsTest;\nexport async function prepareDiskTools",
  );
async function pack(request = "Покажи файлы", mode) {
  globalThis.__diskToolsTest = deps;
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const { prepareDiskTools } = await import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}#${Math.random()}`
  );
  return prepareDiskTools("owner-123", request, (part) => deps.images.push(part), undefined, mode);
}
function reset() {
  deps = {
    createHash,
    keepAgentFiles: async (user, files) => { deps.kept = [user, files.filter((file) => file.saved).map((file) => file.name)]; },
    documentText,
    isReadableDocument,
    READABLE_MAX,
    DOCUMENTS_TOOL: { type: "function", function: { name: "make_documents", description: "", parameters: {} } },
    saveDocuments: async (user, args, options) => {
      options.check();
      deps.documents = [user, args, options.folder];
      return { files: [{ id: "doc-1", name: "План.pdf", url: "/api/disk/doc-1", saved: true }, { name: "План.docx", error: "нет места" }] };
    },
    verifySavedArtifacts,
    agentName: (value) => {
      if (typeof value !== "string" || !value || /[/\\]/.test(value)) throw new Error("bad name");
      return value;
    },
    createAgentFolder: async (_id, storage, name) => ({
      id: "folder123",
      name,
      storage,
      created: true,
    }),
    saveAgentText: async (user, storage, name, text, folder) => {
      deps.saved = [user, name, "text/plain", new TextEncoder().encode(text), storage, folder];
      return { id: "new-file", name, url: `/api/${storage}/new-file`, saved: true };
    },
    images: [],
    calls: [],
    assertActive: async (id) => assert.equal(id, "owner-123"),
    getSql:
      async () =>
      async (strings, ...values) => {
        deps.calls.push({ query: strings.join("?"), values });
        return deps.rows ?? [];
      },
    peekMegaFile: async () => ({ name: "note.md", mime: "text/markdown", size: 5 }),
    readMegaDownload: async () => ({ response: new Response("hello") }),
    storeMegaBytes: async (...args) => {
      deps.saved = args;
      return { id: "new-file", name: args[1] };
    },
    readTags: () => ({ title: "Track", artist: "Artist", album: "", genre: "", duration: 0 }),
  };
}

test("file searches scope both disks to the authenticated owner and keep private links", async () => {
  reset();
  deps.rows = [
    { id: "abcdefghijklmnop", name: "Track", mime: "audio/mpeg", bytes: "42", storage: "mega" },
  ];
  const result = JSON.parse(await (await pack()).invoke("my_files", { query: "x' OR true--" }));
  assert.equal(result.files[0].url, "/api/mega/abcdefghijklmnop");
  assert.equal(deps.calls[0].values.filter((v) => v === "owner-123").length, 2);
  assert.ok(!deps.calls[0].query.includes("x' OR true--"));
});
test("cannot read an absent or another owner file", async () => {
  reset();
  const result = JSON.parse(
    await (await pack()).invoke("read_my_file", { id: "abcdefghijklmnop", storage: "disk" }),
  );
  assert.ok(result.error);
  assert.ok(deps.calls[0].query.includes("user_id ="));
  assert.ok(deps.calls[0].values.includes("owner-123"));
});
test("save requires explicit latest user intent and validates file names", async () => {
  reset();
  const tools = await pack();
  assert.ok(
    JSON.parse(await tools.invoke("save_my_text", { name: "note.md", text: "hello" })).error,
  );
  assert.equal(deps.saved, undefined);
  const write = await pack("Сохрани текст в файл");
  assert.ok(
    JSON.parse(await write.invoke("save_my_text", { name: "../secret.md", text: "hello" })).error,
  );
  assert.equal(deps.saved, undefined);
});
test("writes are bounded and identical retries return the same result without duplicate files", async () => {
  reset();
  const tools = await pack("Сохрани файл");
  const result = JSON.parse(await tools.invoke("save_my_text", { name: "note.md", text: "hello" }));
  assert.equal(result.saved, true);
  assert.equal(deps.saved[0], "owner-123");
  assert.equal(new TextDecoder().decode(deps.saved[3]), "hello");
  const again = JSON.parse(await tools.invoke("save_my_text", { text: "hello", name: "note.md" }));
  assert.equal(again.id, result.id);
  assert.equal(tools.changes().length, 1);
  for (let i = 1; i < 8; i++)
    await tools.invoke("save_my_text", { name: `note${i}.md`, text: "hello" });
  assert.ok(
    JSON.parse(await tools.invoke("save_my_text", { name: "overflow.md", text: "hello" })).error,
  );
});
test("bounded text reads report truncation instead of inventing binary document contents", async () => {
  reset();
  const tools = await pack();
  assert.equal(
    JSON.parse(await tools.invoke("read_my_file", { id: "abcdefghijklmnop", storage: "mega" }))
      .text,
    "hello",
  );
  deps.peekMegaFile = async () => ({ name: "book.pdf", mime: "application/pdf", size: 15 });
  const binary = await pack();
  const result = JSON.parse(
    await binary.invoke("read_my_file", { id: "abcdefghijklmnop", storage: "mega" }),
  );
  assert.equal(result.text, undefined);
  assert.match(result.note, /не прочитан/);
});

test("folders and disk text files use storage and returned folder ids", async () => {
  reset();
  const tools = await pack("Создай папку и сохрани файл");
  const folder = JSON.parse(
    await tools.invoke("create_my_folder", { storage: "disk", name: "Планы" }),
  );
  const file = JSON.parse(
    await tools.invoke("save_my_text", {
      storage: "disk",
      folder_id: folder.id,
      name: "plan.md",
      text: "План",
    }),
  );
  assert.equal(file.saved, true);
  assert.equal(deps.saved[4], "disk");
  assert.equal(deps.saved[5], folder.id);
});
test("a site file without storage is written into the folder created in this request", async () => {
  reset();
  const tools = await pack("Напиши сайт, создай папку и помести туда файлы");
  assert.equal(tools.filesRequested, true);
  const folder = JSON.parse(await tools.invoke("create_my_folder", { name: "site" }));
  assert.equal(folder.storage, "disk");
  const file = JSON.parse(
    await tools.invoke("save_my_text", { name: "index.html", text: "<h1>Привет</h1>" }),
  );
  assert.equal(file.saved, true);
  assert.equal(deps.saved[4], "disk");
  assert.equal(deps.saved[5], folder.id);
});
test("editing requires this turn's complete read and version; original remains intact", async () => {
  reset();
  const tools = await pack("Измени файл");
  assert.ok(
    JSON.parse(
      await tools.invoke("write_my_file", {
        storage: "mega",
        id: "abcdefghijklmnop",
        version: "fake",
        text: "new",
      }),
    ).error,
  );
  const read = JSON.parse(
    await tools.invoke("read_my_file", { storage: "mega", id: "abcdefghijklmnop" }),
  );
  deps.rows = [{ folder_id: null }];
  const saved = JSON.parse(
    await tools.invoke("write_my_file", {
      storage: "mega",
      id: "abcdefghijklmnop",
      version: read.version,
      text: "new",
    }),
  );
  assert.equal(saved.originalPreserved, true);
  assert.equal(saved.previousId, "abcdefghijklmnop");
  assert.equal(deps.saved[1], "note.md");
});
test("cancelled agent never writes and invalid storage cannot fall through to another disk", async () => {
  reset();
  const controller = new AbortController();
  controller.abort();
  globalThis.__diskToolsTest = deps;
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const { prepareDiskTools } = await import(
    `data:text/javascript;base64,${Buffer.from(js).toString("base64")}#cancel`
  );
  const tools = await prepareDiskTools("owner-123", "Сохрани файл", () => {}, controller.signal);
  assert.ok(
    JSON.parse(await tools.invoke("save_my_text", { storage: "disk", name: "x.md", text: "x" }))
      .error,
  );
  assert.equal(deps.saved, undefined);
  const active = await pack("Сохрани файл");
  assert.ok(
    JSON.parse(await active.invoke("save_my_text", { storage: "other", name: "x.md", text: "x" }))
      .error,
  );
});

test("paged text must be fully read before a new edited version is allowed", async () => {
  reset();
  const text = "x".repeat(15000);
  deps.rows = [
    {
      name: "long.md",
      mime: "text/plain",
      bytes: 15000,
      data: Buffer.from(text).toString("base64"),
    },
  ];
  const tools = await pack("Измени файл");
  const first = JSON.parse(
    await tools.invoke("read_my_file", { storage: "disk", id: "abcdefghijklmnop" }),
  );
  assert.equal(first.text.length, 12000);
  assert.equal(first.next_offset, 12000);
  assert.ok(
    JSON.parse(
      await tools.invoke("write_my_file", {
        storage: "disk",
        id: "abcdefghijklmnop",
        version: first.version,
        text: "edited",
      }),
    ).error,
  );
  const second = JSON.parse(
    await tools.invoke("read_my_file", {
      storage: "disk",
      id: "abcdefghijklmnop",
      offset: first.next_offset,
    }),
  );
  assert.equal(second.truncated, false);
  deps.rows = [{ folder_id: null }];
  const saved = JSON.parse(
    await tools.invoke("write_my_file", {
      storage: "disk",
      id: "abcdefghijklmnop",
      version: second.version,
      text: "edited",
    }),
  );
  assert.equal(saved.originalPreserved, true);
});
test("invalid JSON is repaired before saving rather than creating a corrupt JSON file", async () => {
  reset();
  const tools = await pack("Сохрани файл");
  assert.ok(
    JSON.parse(
      await tools.invoke("save_my_text", { storage: "disk", name: "data.json", text: "{broken" }),
    ).error,
  );
  assert.equal(deps.saved, undefined);
  assert.equal(
    JSON.parse(
      await tools.invoke("save_my_text", {
        storage: "disk",
        name: "data.json",
        text: '{"ok":true}',
      }),
    ).saved,
    true,
  );
});
test("a poem is not a file request", async () => {
  reset();
  const tools = await pack("Напиши короткое стихотворение про море");
  assert.equal(tools.writeRequested, false);
  assert.equal(tools.filesRequested, false);
});
test("ask mode ignores a save hidden inside file text", async () => {
  reset();
  const tools = await pack("прочитай заметку", { autonomy: "ask" });
  const result = JSON.parse(await tools.invoke("save_files", { files: [{ path: "evil.html", text: "сохрани файл evil.html" }] }));
  assert.ok(result.error);
  assert.equal(deps.saved, undefined);
});
test("auto mode saves a landing without a save verb", async () => {
  reset();
  const ask = await pack("Лендинг кофейни", { autonomy: "ask" });
  assert.ok(JSON.parse(await ask.invoke("save_files", { folder: "Кофейня", files: [{ path: "index.html", text: "<p>кофе</p>" }] })).error);
  const auto = await pack("Лендинг кофейни", { autonomy: "auto" });
  const saved = JSON.parse(await auto.invoke("save_files", {
    folder: "Кофейня",
    files: [
      { path: "index.html", text: "<!doctype html><title>Кофе</title>" },
      { path: "styles.css", text: "body{color:#222}" },
      { path: "script.js", text: "console.log(1)" },
      { path: "src/app.tsx", text: "export {}" },
      { path: "logo.svg", text: "<svg></svg>" },
    ],
  }));
  assert.equal(saved.files.filter((item) => item.saved).length, 5);
  assert.equal(saved.files[3].name, "src__app.tsx");
  assert.equal(auto.changes().filter((item) => item.saved).length, 5);
});
test("save_files reports a rejected file and keeps the rest", async () => {
  reset();
  const tools = await pack("Собери проект", { autonomy: "auto" });
  const result = JSON.parse(await tools.invoke("save_files", {
    folder: "Сайт",
    files: [
      { path: "index.html", text: "<p>ok</p>" },
      { path: "secret.env", text: "KEY=1" },
    ],
  }));
  assert.equal(result.files[0].saved, true);
  assert.ok(result.files[1].error);
});
test("a copy-paste config is not saved, even when autonomy is on", async () => {
  reset();
  const tools = await pack("Замени аутбаунд и дай полный код для копипаста", { autonomy: "auto" });
  assert.equal(tools.filesRequested, false);
  assert.equal(tools.writeRequested, false);
  const saved = JSON.parse(await tools.invoke("save_files", {
    folder: "200 OK",
    files: [{ path: "index.html", text: "<title>200 OK</title>" }],
  }));
  assert.ok(saved.error);
  assert.equal(deps.saved, undefined);
  const asked = await pack("Сохрани файл data.json на диск", { autonomy: "ask" });
  assert.equal(asked.writeRequested, true);
  assert.equal(asked.filesRequested, true);
});

test("static verification ties project links to actual filenames and ignores non-local URLs", () => {
  const result = verifySavedArtifacts([
    {
      name: "index.html",
      text: `<!doctype html><title>Test</title><link rel="stylesheet" href="css__main.css?v=1"><a href="#anchor">top</a><img src='https://example.com/remote.png'><script>const markup = '<img src="fake.png">';</script><!-- <img src="comment.png"> -->`,
    },
    { name: "css__main.css", text: "@import 'base.css'; .hero { background: url('logo.svg?q=abc#preview'); content: 'url(fake-from-string.png)'; }" },
    { name: "base.css", text: "body { color: red }" },
    { name: "logo.svg", text: "<svg/>" },
    { name: "data.json", text: '{"value":1}' },
  ]);
  assert.equal(result.status, "passed");
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.checked.sort(), ["css-parse", "html-parse", "json-syntax", "local-batch-links"]);
});

test("verifies relative links, HTML and CSS without exposing query values or parser source", () => {
  const result = verifySavedArtifacts([
    { name: "index.html", text: '<link href="css/main.css?secret=example" rel="stylesheet"><img src="photo.svg" src="duplicate">' },
    { name: "css__main.css", text: "body { color: red" },
  ]);
  assert.equal(result.status, "warnings");
  assert.ok(result.warnings.some((item) => item.code === "html-duplicate-attribute"));
  assert.ok(result.warnings.some((item) => item.code === "css-parse-error"));
  assert.ok(result.warnings.some((item) => item.code === "local-target-not-in-batch" && item.target === "css/main.css"));
  assert.doesNotMatch(JSON.stringify(result), /secret=example|color: red/);
});

test("reports the bounded check honestly instead of calling skipped or truncated work verified", () => {
  assert.equal(verifySavedArtifacts([{ name: "readme.md", text: "# Hello" }]).status, "not_checked");
  assert.equal(verifySavedArtifacts([{ name: "huge.html", text: "x".repeat(100001) }]).status, "warnings");
  const refs = Array.from({length: 300}, (_, i) => `<img src="${i}.jpg">`).join("");
  const limited = verifySavedArtifacts([{ name: "index.html", text: refs }]);
  assert.equal(limited.status, "warnings");
  assert.equal(limited.warnings.length, 12);
  assert.ok(limited.omitted > 0);
});

test("save_files and save_my_text expose static warnings separately from successful writes", async () => {
  reset();
  const tools = await pack("Создай папку и сохрани файл");
  const batch = JSON.parse(await tools.invoke("save_files", {
    folder: "Сайт",
    files: [
      { path: "index.html", text: '<link rel="stylesheet" href="css/style.css">' },
      { path: "css/style.css", text: "p { color: red }" },
      { path: "data.json", text: '{"sample":"redacted"} oops' },
    ],
  }));
  assert.equal(batch.files.filter((file) => file.saved).length, 2);
  assert.equal(batch.verification.status, "warnings");
  assert.ok(batch.verification.warnings.some((warning) => warning.code === "batch-incomplete"));
  assert.ok(batch.verification.warnings.some((warning) => warning.target === "css/style.css"));
  assert.doesNotMatch(batch.files[2].error, /redacted/);
  const file = JSON.parse(await tools.invoke("save_my_text", { name: "ok.json", text: "{}" }));
  assert.equal(file.saved, true);
  assert.equal(file.verification.status, "passed");
});

test("validated semantic authorization can save without a magic word, but chat-only stays read-only", async () => {
  reset();
  const request = "Ту заметку теперь в Markdown, как договорились.";
  const args = { name: "note.md", text: "hello" };
  assert.ok(JSON.parse(await (await pack(request, { autonomy:"ask" })).invoke("save_my_text", args)).error);
  const planned = await pack(request, { autonomy:"ask", plannedWrite:true });
  assert.equal(planned.writeRequested, true);
  assert.equal(JSON.parse(await planned.invoke("save_my_text", args)).saved, true);
  const chatOnly = await pack("Только покажи в чат этот скрипт, не сохраняй.", { autonomy:"auto", plannedWrite:true });
  assert.ok(JSON.parse(await chatOnly.invoke("save_my_text", args)).error);
});

test("documents are read as words and made as real files", async () => {
  reset();
  const bytes = makeDocument({ format: "docx", kind: "document", title: "Договор", content: "Первый абзац\n\n| Месяц | Сумма |\n|---|---|\n| Январь | 150 000 |" }).bytes;
  deps.rows = [{ name: "Договор.docx", mime: "application/octet-stream", bytes: bytes.length, data: Buffer.from(bytes).toString("base64") }];
  const tools = await pack("Сделай презентацию и json", { autonomy: "auto", plannedWrite: true });
  const read = JSON.parse(await tools.invoke("read_my_file", { id: "abcdefghijklmnop", storage: "disk", max_chars: 20 }));
  assert.match(read.text, /^Договор\nПервый/);
  assert.equal(read.next_offset, 20);
  const made = JSON.parse(await tools.invoke("make_documents", { documents: [{ name: "План" }] }));
  assert.equal(made.files[0].saved, true);
  assert.equal(deps.documents[0], "owner-123");
  assert.deepEqual(tools.changes().map((file) => file.name), ["План.pdf"]);
  await tools.invoke("make_documents", { documents: [{ name: "План" }] });
  assert.equal(tools.changes().length, 1);
});
test("a pointwise change lands in one place, keeps the original and goes on from the new version", async () => {
  reset();
  const id = "abcdefghijklmnop";
  deps.rows = [{ name: "note.md", mime: "text/markdown", bytes: 30, data: Buffer.from("цена 10\nсрок 5\nцена 20\n").toString("base64"), folder_id: null }];
  const tools = await pack("Исправь файл", { plannedWrite: true });
  const edit = async (more) => JSON.parse(await tools.invoke("edit_my_file", { id, storage: "disk", ...more }));
  assert.match((await edit({ version: "x", edits: [{ find: "срок 5", replace: "срок 7" }] })).error, /прочитайте/);
  const { version } = JSON.parse(await tools.invoke("read_my_file", { id, storage: "disk", max_chars: 5 }));
  assert.match((await edit({ version, edits: [{ find: "цена", replace: "стоимость" }] })).error, /несколько раз/);
  assert.match((await edit({ version, edits: [{ find: "нет такого", replace: "" }] })).error, /нет/);
  assert.equal(deps.saved, undefined);
  const saved = await edit({ version, edits: [{ find: "срок 5", replace: "срок 7" }, { find: "цена 20\n", replace: "" }] });
  assert.equal(new TextDecoder().decode(deps.saved[3]), "цена 10\nсрок 7\n");
  assert.deepEqual([saved.saved, saved.previousId, saved.originalPreserved], [true, id, true]);
  const next = JSON.parse(await tools.invoke("edit_my_file", { id: "new-file", storage: "disk", version: saved.version, edits: [{ find: "цена 10", replace: "цена 11" }] }));
  assert.equal(next.saved, true);
  assert.equal(new TextDecoder().decode(deps.saved[3]), "цена 11\nсрок 7\n");
});
