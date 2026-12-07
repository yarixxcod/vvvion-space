import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import React from "react";
import jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const tx = { useTx: () => value => value.ru };
const icons = new Proxy({}, { get: (_target, key) => typeof key === "string" && key !== "__esModule" ? () => null : undefined });
function load(name, mocks) {
  const source = readFileSync(`src/components/yaronetic/${name}.tsx`, "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(id => ({
    react: React, "react/jsx-runtime": jsx, "lucide-react": icons,
    "@/lib/lang": tx, "@/lib/utils": { cn: (...args) => args.filter(Boolean).join(" ") },
    "@/lib/circle-history": { useCircleNest() {} },
    ...mocks,
  })[id] ?? {}, mod, mod.exports);
  return mod.exports;
}

const loader = load("page-loader", {});
const shared = { "@/components/yaronetic/page-loader": loader };
const { Library } = load("library", {
  ...shared, "@/lib/auth/use-current-user": { useCurrentUser: () => ({ id: "fixture" }) },
});
const { Screen } = load("screen", shared);

test("leisure: books and videos start with one shared full-size loading status", () => {
  for (const [Component, heading] of [[Library, "Читальня"], [Screen, "Смотрельня"]]) {
    const html = renderToStaticMarkup(React.createElement(Component));
    assert.match(html, new RegExp(`<h3[^>]*>${heading}</h3>`));
    assert.match(html, /data-page-loader="section" data-loader-fill="true"/);
    assert.equal([...html.matchAll(/role="status"/g)].length, 1);
    assert.doesNotMatch(html, /vv-orbit-mark--compact|overflow-y-auto|Полка пуста|Пока нет роликов/);
  }
});
