import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIO_PROMPT, readScenarioFlag } from "./scenario-prompt.server.ts";
import { AGENT_CORE, AGENT_LOCKED_RULES, buildSystemPrompt } from "./agent-prompt.ts";

test("scenario is opt-in with a strict boolean; images never use it", () => {
  for (const value of [undefined, null, 0, 1, "true", "false", {}, []])
    assert.equal(readScenarioFlag({ scenario: value }), false);
  assert.equal(readScenarioFlag({ scenario: true }), true);
  assert.equal(readScenarioFlag({ scenario: true, mode: "image" }), false);
  assert.equal(readScenarioFlag({ systemPrompt: SCENARIO_PROMPT }), false);
  assert.equal(readScenarioFlag(null), false);
});
test("scenario and locked rules survive oversized style and tool/context tails", () => {
  const result = buildSystemPrompt({
    core: AGENT_CORE,
    scenario: SCENARIO_PROMPT,
    catalogPrompt: "s".repeat(80000),
    protocols: "p".repeat(80000),
    memoryNote: "m".repeat(80000),
  });
  assert.ok(result.text.startsWith(AGENT_LOCKED_RULES));
  assert.ok(result.text.includes(SCENARIO_PROMPT.trim()));
  assert.match(result.text, /Обязательный протокол сценария/);
  assert.ok(result.text.length <= result.limit);
  assert.equal(result.limit, 56000);
  assert.equal(result.cut, true);
  assert.ok(SCENARIO_PROMPT.length > 23000);
  assert.equal(buildSystemPrompt({ core: AGENT_CORE }).limit, 24000);
});
