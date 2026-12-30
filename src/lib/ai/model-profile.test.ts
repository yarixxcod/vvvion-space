import assert from "node:assert/strict";
import { test } from "node:test";
import { modelProfile } from "./model-profile.ts";

test("custom providers use native tools by default and can opt out explicitly", () => {
  assert.equal(modelProfile("grok-4").tools, "native");
  assert.equal(modelProfile("grok-4").core, "full");
  assert.equal(modelProfile("grok-4").reasoning.first, "medium");
  assert.equal(modelProfile("deepseek-chat").maxOutputTokens, 32_768);
  assert.equal(modelProfile("ernie-4").core, "lite");
  assert.equal(modelProfile("my-local", "custom").tools, "native");
  assert.equal(modelProfile("gpt-5", "custom").tools, "native");
  assert.equal(modelProfile("claude-sonnet", "custom").tools, "native");
  assert.equal(modelProfile("ernie-4", "custom", true).tools, "native");
  assert.equal(modelProfile("grok-4", "custom", false).tools, "json");
  assert.equal(modelProfile("grok-4", "builtin", false).tools, "native");
});
