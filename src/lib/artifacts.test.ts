import test from "node:test";
import assert from "node:assert/strict";
import { artifactHeading, documentExcerpt, artifactFileName, artifactKind, artifactPreview, extractArtifacts, fencedBlocks, findArtifact, revisePrompt, artifactFile, forgeProjectOf, worthKeeping } from "./artifacts.ts";

const page = (title: string, body = "x".repeat(200)) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const msg = (id: string, role: "user" | "assistant", content: string, createdAt = Number(id)) => ({ id, role, content, createdAt });
const fence = (lang: string, code: string) => "```" + lang + "\n" + code + "\n```";

test("fences keep their exact code, respect longer outer marks and ignore unfinished blocks", () => {
  assert.deepEqual(fencedBlocks("a\n````md\n```js\n1\n```\n````\nb").map((b) => b.code), ["```js\n1\n```"]);
  assert.deepEqual(fencedBlocks("```html\n<p>"), []);
});
test("only substantial content becomes an artifact; service cards never do", () => {
  assert.equal(artifactKind("html", "<b>1</b>"), null);
  assert.equal(artifactKind("html", page("A")), "html");
  assert.equal(artifactKind("", page("A")), "html");
  assert.equal(artifactKind("html", `<svg viewBox="0 0 1 1">${"<path/>".repeat(20)}</svg>`), "svg");
  assert.equal(artifactKind("vvvion-card", "x\n".repeat(90)), null);
  assert.equal(artifactKind("python", "x\n".repeat(30)), "code");
  assert.equal(artifactKind("python", "x"), null);
});
test("same title and a named revision both append versions", () => {
  const list = extractArtifacts({ id: "chat", title: "T", messages: [
    msg("1", "user", "сделай"), msg("2", "assistant", fence("html", page("Кофейня", "a".repeat(200)))),
    msg("3", "user", "другой цвет"), msg("4", "assistant", fence("html", page("Кофейня", "b".repeat(200)))),
    msg("5", "user", revisePrompt("Кофейня", "меню")), msg("6", "assistant", fence("html", page("Кофейня и меню", "c".repeat(200)))),
    msg("7", "assistant", fence("html", page("Другое"))),
  ] });
  assert.equal(list.length, 2);
  const cafe = list.find((item) => item.title === "Кофейня")!;
  assert.deepEqual(cafe.versions.map((v) => v.messageId), ["2", "4", "6"]);
  assert.equal(findArtifact(list, page("Кофейня", "b".repeat(200)) + "\n")?.version, 1);
  assert.equal(findArtifact(list, "нет"), null);
});
test("two unnamed snippets of one answer do not overwrite each other", () => {
  const code = (c: string) => Array(30).fill(c).join("\n");
  const list = extractArtifacts({ id: "c", title: "", messages: [msg("1", "assistant", fence("py", code("a")) + "\n" + fence("py", code("b")))] });
  assert.equal(list.length, 2);
});
test("file names are safe and previews wrap fragments", () => {
  assert.equal(artifactFileName({ title: "../a/b?", kind: "html", lang: "html" }), "..ab.html");
  assert.equal(artifactFileName({ title: "main.py", kind: "code", lang: "python" }), "main.py");
  assert.equal(artifactFileName({ title: "python", kind: "code", lang: "python" }), "python.py");
  assert.match(artifactPreview("html", "<p>1</p>"), /^<!doctype html>/);
  assert.equal(artifactPreview("html", page("A")), page("A"));
});

test("nameless code is called by its first comment and documents preview as text", () => {
  const code = (text: string, title = "bash") => ({ title, kind: "code" as const, lang: "bash", versions: [{ code: text, at: 1, messageId: "m" }] as never });
  assert.equal(artifactHeading(code("#!/bin/sh\n# Проверить память и swap\nfree -h")), "Проверить память и swap");
  assert.equal(artifactHeading(code("free -h", "bash 2")), "bash 2");
  assert.equal(artifactHeading(code("# note\nls", "deploy.sh")), "deploy.sh");
  assert.equal(documentExcerpt("# Заголовок\n\n| Место | Цена |\n|---|---|\n| **Кафе** | 100 |\n- [сайт](https://a.b)"), "Заголовок\n\nМесто · Цена\nКафе · 100\n• сайт");
});

test("only finished work from a chat is kept by itself", () => {
  const item = (kind: "html" | "svg" | "document" | "code", code: string, title = "ts", more = 0) => ({ kind, title, lang: "ts", versions: Array.from({ length: 1 + more }, (_, at) => ({ messageId: String(at), at, code })) });
  assert.equal(worthKeeping(item("html", `<h1>${"а".repeat(500)}</h1>`)), true);
  assert.equal(worthKeeping(item("html", `<b>${"а".repeat(200)}</b>`)), false);
  assert.equal(worthKeeping(item("code", "x\n".repeat(30))), false, "a snippet in an explanation");
  assert.equal(worthKeeping(item("code", "x\n".repeat(30), "server.ts")), true, "a named file");
  assert.equal(worthKeeping(item("code", "x\n".repeat(80))), true);
  assert.equal(worthKeeping(item("document", "# А\n\n## Б\n\n" + "текст ".repeat(100))), true);
  assert.equal(worthKeeping(item("code", "x", "ts", 1)), true, "asked to be reworked");
});

test("a file artifact opens only our own storage", () => {
  const file = (url: string) => artifactFile({ kind: "file", versions: [{ messageId: "", at: 1, code: JSON.stringify({ url, name: "План.pptx", bytes: 1 }) }] });
  assert.equal(file("/api/disk/abcdefgh1")?.name, "План.pptx");
  assert.equal(file("https://example.com/x"), null);
  assert.equal(file("/api/disk/../../x"), null);
  assert.equal(forgeProjectOf("forge:abcdefgh1"), "abcdefgh1");
  assert.equal(forgeProjectOf("chat:html:a"), null);
});
