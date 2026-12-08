import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(
  new URL("../src/components/yaronetic/model-face.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
  },
});
const module = { exports: {} };
new Function("module", "exports", "require", outputText)(module, module.exports, require);
const { ModelFace, FACE_VARIANTS, isFaceVariant } = module.exports;
const moods = { idle: "calm", think: "thinking", talk: "speaking", happy: "joy" };
const face = (variant, mood, size = 36) =>
  React.createElement(ModelFace, { name: "VVVion", variant, mood, size });

test("six saved IDs render four distinct Soft Clay expressions each", () => {
  assert.deepEqual(
    FACE_VARIANTS.map((item) => item.id),
    ["pebble", "moon", "spark", "visor", "bloom", "pixel"],
  );
  for (const { id } of FACE_VARIANTS) {
    assert.equal(isFaceVariant(id), true);
    const expressions = Object.entries(moods).map(([mood, expression]) => {
      const svg = renderToStaticMarkup(face(id, mood));
      assert.ok(svg.includes(`data-expression="${expression}"`));
      assert.ok(svg.includes('viewBox="0 0 120 120"'));
      assert.ok(svg.includes('aria-hidden="true"'));
      assert.doesNotMatch(svg, /<script|<foreignObject|data:|<image|<iframe/i);
      return svg.slice(svg.indexOf("<g"));
    });
    assert.equal(new Set(expressions).size, 4, id);
  }
});

test("face gradients are stable across SSR and unique within a render", () => {
  const gallery = () =>
    React.createElement(
      "div",
      null,
      ...FACE_VARIANTS.flatMap(({ id }) => ["idle", "talk"].map((mood) => face(id, mood, 28))),
    );
  const markup = renderToString(gallery());
  const ids = [...markup.matchAll(/Gradient id="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, 12);
  for (const id of ids) assert.ok(markup.includes(`fill="url(#${id})"`));
  assert.equal(markup, renderToString(gallery()));
});

test("error and additional chat states resolve to valid SVG and CSS honors low-motion", () => {
  for (const mood of ["oops", "look", "wonder", "draw", "seek"]) {
    assert.doesNotMatch(renderToStaticMarkup(face(undefined, mood)), /undefined/);
  }
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.ai-face \* \{ animation: none/);
  assert.match(css, /html\.vv-lowend \.ai-face \* \{ animation: none/);
});
