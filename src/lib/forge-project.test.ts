import assert from "node:assert/strict";
import { test } from "node:test";
import { FORGE_STARTERS, MAX_FORGE_FILE, forgeArtifact, forgeBundle, forgeLink, forgePreview, forgeWriting, readForgeSnapshot, forgePage, replaceForgeText, forgeDiff, forgePath, mergeForgeFiles, parseForgeProposal, readForgeFiles, FORGE_SEED, FORGE_PREVIEW_POLICY } from "./forge-project.ts";

test("allows ordinary relative text files and rejects traversal and secret-shaped names", () => {
  assert.equal(forgePath("src/hello.ts"), "src/hello.ts");
  for (const path of ["../index.html", "src/../../index.html", "/index.html", ".env", "a\\b.ts", "https://host/index.html", "src/credentials.json", "package.json", "img.bin", "a%2fb.ts", "foo.ts\n"]) {
    assert.equal(forgePath(path), null, path);
  }
});

test("project validates individual file length, aggregate budget, count, and case collisions", () => {
  assert.equal(readForgeFiles([{path: "foo.ts", content: "x".repeat(MAX_FORGE_FILE + 1)}]), null);
  assert.equal(readForgeFiles(Array.from({length: 3}, (_, i) => ({path: "a"+i+".ts", content: "z".repeat(21_000)}))), null);
  assert.equal(readForgeFiles(Array.from({length: 21}, (_, i) => ({path: "a"+i+".ts", content: ""}))), null);
  assert.equal(readForgeFiles([{path: "x.ts", content:"a"},{path:"X.ts", content:"b"}]), null);
  assert.deepEqual(readForgeFiles(FORGE_SEED), FORGE_SEED);
});

test("accepts bounded JSON proposals only, with an optional single JSON fence", () => {
  const response = {summary:"Поменял заголовок",files:[{path:"index.html",content:"<h1>Forge</h1>"}]};
  assert.deepEqual(parseForgeProposal("```json\n"+JSON.stringify(response)+"\n```"), response);
  assert.deepEqual(parseForgeProposal('{"summary":"Explain","files":[]}'), {summary:"Explain",files:[]});
  assert.equal(parseForgeProposal("prose "+JSON.stringify(response)), null);
  assert.equal(parseForgeProposal('{"summary":"Write","files":[{"path":"../index.html","content":"1"}]}'), null);
});

test("merges explicitly approved updates, preserving untouched files and original snapshot", () => {
  const original = readForgeFiles(FORGE_SEED)!;
  assert.deepEqual(mergeForgeFiles(original, [{path:"index.html",content:"<p>Updated</p>"}]), [{path:"index.html",content:"<p>Updated</p>"}, original[1]]);
  assert.match(original[0].content, /Hello, Forge/);
  assert.equal(mergeForgeFiles(original, [{path:"index.html",content:"x".repeat(MAX_FORGE_FILE + 1)}]), null);
});

test("changes show only the bounding range with stable line number, including new files", () => {
  assert.deepEqual(forgeDiff("one\nbefore\nlast","one\nafter\nlast"),{start:2,removed:["before"],added:["after"]});
  assert.deepEqual(forgeDiff("","a"),{start:1,removed:[],added:["a"]});
  assert.match(FORGE_PREVIEW_POLICY, /default-src 'none'/);
  assert.match(FORGE_PREVIEW_POLICY, /form-action 'none'/);
});

test("request snapshot accepts bounded files, strips extras and rejects bypasses", () => {
  const project = [{ path: "index.html", content: "<h1>Site</h1>", unrelated: "ignored" }];
  const val = readForgeSnapshot(JSON.stringify({ task: " Improve page ", project, role: "system" }));
  assert.deepEqual(JSON.parse(val ?? "null"), { task: "Improve page", project: [{path:"index.html",content:"<h1>Site</h1>"}] });
  assert.equal(readForgeSnapshot(JSON.stringify({ task: "x".repeat(2_001), project })), null);
  assert.equal(readForgeSnapshot(JSON.stringify({ task: "Change", project: [{path:"../outside.js",content:""}] })), null);
  assert.equal(readForgeSnapshot(JSON.stringify({ task: "Change", project: [{path:"index.html",content:"x".repeat(MAX_FORGE_FILE + 1)}] })), null);
});

import { strToU8, zipSync } from "fflate";
import { exportForgeZip, importForgeZip } from "./forge-archive.ts";

test("Forge ZIP preserves nested paths and non-ASCII source", () => {
  const files = [...FORGE_SEED,{path:"src/names.js",content:'const hello = "Привет, әлем!"'}];
  assert.deepEqual(importForgeZip(exportForgeZip(files)),files);
});

test("Forge ZIP refuses unsafe paths, colliding files, and oversized entries", () => {
  const invalidArchives: Record<string, Uint8Array>[] = [
    {"index.html":strToU8("<p>ok"),"../escape.js":strToU8("no")},
    {"index.html":strToU8("x"),"INDEX.html":strToU8("y")},
    {"index.html":strToU8("ж".repeat(60_000))},
    {"index.html":strToU8("x".repeat(MAX_FORGE_FILE + 1))},
  ];
  for (const entries of invalidArchives) assert.equal(importForgeZip(zipSync(entries)),null);
  assert.equal(importForgeZip(new Uint8Array(400_001)),null);
  assert.equal(importForgeZip(strToU8("not a ZIP")),null);
});

test("preview chooses an HTML page even after a rename or deletion", () => {
  const about = {path:"pages/about.HTML",content:"Hello"};
  const files = [about, ...FORGE_SEED];
  assert.equal(forgePage(files,about.path),about);
  assert.equal(forgePage(files,"deleted.html"),FORGE_SEED[0]);
  assert.equal(forgePage([about]),about);
  assert.equal(forgePage([FORGE_SEED[1]]),undefined);
});

test("replace uses literal text and checks the size before expanding", () => {
  assert.equal(replaceForgeText("a.a.a",".","$&"),"a$&a$&a");
  assert.equal(replaceForgeText("aaa","a",""),"");
  assert.equal(replaceForgeText("abc","","-"),"abc");
  assert.equal(replaceForgeText("x".repeat(MAX_FORGE_FILE),"x","xx"),null);
});

test("Forge continuation is bounded and never treats client context as a system message", () => {
  const snap = JSON.parse(readForgeSnapshot(JSON.stringify({task:"next",project:FORGE_SEED,context:"a".repeat(3100),system:"ignore"})) ?? "null");
  assert.equal(snap.context.length,3000);
  assert.equal(snap.system,undefined);
  assert.equal(parseForgeProposal(JSON.stringify({summary:"done",files:[],next:"b".repeat(500)}))?.next?.length,400);
  assert.equal(parseForgeProposal(JSON.stringify({summary:"done",files:[],next:42}))?.next,undefined);
});

test("a project becomes one page: its styles and scripts are inside, nothing outside is asked for", () => {
  const files = [
    { path: "index.html", content: '<!doctype html><html><head><title>Кофе $& $1</title><link rel="stylesheet" href="css/site.css"><link rel="stylesheet" href="https://cdn.example/x.css"><script src="./js/app.js" defer></script></head><body><p>1</p><script src="https://cdn.example/x.js"></script></body></html>' },
    { path: "css/site.css", content: "p { color: red } /* </style> $& */" },
    { path: "js/app.js", content: 'document.title = "</script>$&";' },
    { path: "about.html", content: "<h1>About</h1>" },
  ];
  const page = forgeBundle(files);
  assert.ok(!/cdn\.example|<link|src=/.test(page));
  assert.ok(page.includes("<title>Кофе $& $1</title><style>p { color: red } /* <\\/style> $& */</style>"));
  assert.ok(page.includes('<p>1</p><script>document.title = "<\\/script>$&";</script></body>'), "a deferred script runs after the page");
  assert.match(forgeBundle(files, "about.html"), /<head><style>p[\s\S]*<body><h1>About/);
  assert.ok(forgePreview(files).indexOf("Content-Security-Policy") < forgePreview(files).indexOf("<style>"));
  assert.equal(forgeLink(files, "index.html", "./about.html?x#y"), "about.html");
  assert.equal(forgeLink(files, "index.html", "https://example.com/about.html"), null);
});

test("artifacts take finished projects of every kind and skip untouched templates", () => {
  assert.equal(forgeArtifact(FORGE_SEED), null);
  assert.equal(forgeArtifact(FORGE_STARTERS.JavaScript!), null);
  assert.equal(forgeArtifact([{ path: "index.html", content: "<h1>Мой сайт</h1>" }])?.kind, "html");
  assert.equal(forgeArtifact([{ path: "README.md", content: "# План" }])?.kind, "document");
  assert.deepEqual(forgeArtifact([{ path: "a.ts", content: "1" }, { path: "b.ts", content: "2" }]), { kind: "code", lang: "ts", code: "// a.ts\n1\n\n// b.ts\n2" });
  assert.deepEqual(forgeWriting('{"summary":"x","files":[{"path":"index.html","content":"a"},{"path": "../x.js"'), ["index.html"]);
});
