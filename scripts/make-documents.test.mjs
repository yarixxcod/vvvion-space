import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as make from "../src/lib/files/make/index.ts";
import * as theme from "../src/lib/files/make/theme.ts";

const log = { saved: [], folders: [], queries: [] };
const files = {
  agentName: (value) => { if (!value || value.length > 75 || /[/\\]/.test(value)) throw new Error("bad name"); return value; },
  createAgentFolder: async (_user, storage, name) => { log.folders.push(name); return { id: "folder-1", name, storage, created: true }; },
  saveAgentBytes: async (user, storage, name, mime, bytes, folder) => { log.saved.push({ user, storage, name, mime, size: bytes.length, folder }); return { id: `f${log.saved.length}`, name, storage, url: `/api/${storage}/f${log.saved.length}`, bytes: bytes.length, saved: true }; },
};
const deps = { "@/lib/ai/agent-files.server": files, "@/lib/files/make/index": make, "@/lib/files/make/theme": theme,
  "@/lib/db": { getSql: async () => async (strings, ...values) => { log.queries.push(values); return []; } } };
const module = { exports: {} };
new Function("require", "module", "exports", ts.transpileModule(readFileSync("src/lib/ai/make-documents.server.ts", "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)((id) => deps[id], module, module.exports);
const { saveDocuments, DOCUMENTS_TOOL } = module.exports;

test("several documents in several formats land in one folder", async () => {
  const out = await saveDocuments("owner", { folder: "Аренда", documents: [
    { name: "План: 1/2.pdf", kind: "presentation", formats: ["pdf", ".PPTX"], title: "План", color: "green", content: "## Слайд\n- текст ![x](/api/disk/someone-else)" },
    { name: "Договор", kind: "document", formats: ["word"], title: "Договор", content: "Текст" },
    { name: "Пустой", kind: "document", formats: ["pdf"], title: "Пустой", content: " " },
  ] }, { folder: null, check: () => {} });
  assert.deepEqual(log.saved.map((file) => [file.name, file.folder, file.user]), [["План 1 2.pdf", "folder-1", "owner"], ["План 1 2.pptx", "folder-1", "owner"], ["Договор.docx", "folder-1", "owner"]]);
  assert.deepEqual(log.folders, ["Аренда"]);
  assert.match(log.saved[2].mime, /wordprocessingml/);
  assert.equal(out.files.length, 4);
  assert.ok(out.files[0].warnings.length, "someone else's picture is not used");
  assert.deepEqual(log.queries[0], ["someone-else", "owner"]);
  assert.ok(out.files[3].error);
  assert.ok(JSON.stringify(DOCUMENTS_TOOL).length < 4_500);
});

test("a stopped job writes nothing more", async () => {
  const before = log.saved.length;
  const out = await saveDocuments("owner", { documents: [{ name: "A", kind: "document", formats: ["pdf"], title: "A", content: "Текст" }] }, { folder: null, check: () => { throw new Error("stop"); } });
  assert.equal(log.saved.length, before);
  assert.equal(out.files[0].error, "stop");
});
