import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const nativeRequire = createRequire(import.meta.url);
const module = { exports: {} };
const require = (name) => name === "./spinner" ? { Spinner: () => null } : name === "@/lib/lang" ? { useTx: () => (translations) => translations.ru } :
  name === "@/lib/utils" ? { cn: (...values) => values.filter(Boolean).join(" ") } : name.startsWith("@/lib/ai/voice-") || name === "./voice-shell" ? load(name.startsWith("@/") ? `src/${name.slice(2)}.ts` : "src/components/yaronetic/voice-shell.tsx") : nativeRequire(name);
function load(path) {
  const exports = {};
  new Function("exports", "require", ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, require);
  return exports;
}
const compiled = ts.transpileModule(readFileSync("src/components/yaronetic/voice-player.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("exports", "require", compiled)(module.exports, require);
const { VoicePlayer, isVoiceAudio, voiceClock } = module.exports;
test("OGG and Opus identification, duration formatting and safe audio source", () => {
  assert.equal(isVoiceAudio("voice.opus", "application/octet-stream"), true);
  assert.equal(isVoiceAudio("track.ogg", ""), true);
  assert.equal(isVoiceAudio("record", "audio/opus"), true);
  assert.equal(isVoiceAudio("record", "audio/ogg;codecs=opus"), true);
  assert.equal(isVoiceAudio("photo.png", "image/png"), false);
  assert.equal(voiceClock(NaN), "0:00");
  assert.equal(voiceClock(125.8), "2:05");
  assert.equal(renderToStaticMarkup(React.createElement(VoicePlayer, {src:"javascript:alert(1)",name:"voice.ogg"})), "");
  assert.equal(renderToStaticMarkup(React.createElement(VoicePlayer, {src:"//evil.invalid/audio.ogg",name:"voice.ogg"})), "");
});
test("shared player provides labelled keyboard controls, seek, speed, synthetic badge and download without autoplay", () => {
  const html = renderToStaticMarkup(React.createElement(VoicePlayer, {src:"/api/disk/test", name:"voice.ogg", synthetic:true}));
  assert.match(html, /Голосовое от ИИ/);
  assert.match(html, /aria-label="Воспроизвести"/);
  assert.match(html, /aria-label="Позиция воспроизведения"/);
  assert.match(html, /aria-label="Скорость 1×"/);
  assert.match(html, /download="voice.ogg"/);
  assert.match(html, /aria-label="Показать текст"/);
  assert.match(html, /<audio/);
  assert.doesNotMatch(html, /autoplay/i);
});
