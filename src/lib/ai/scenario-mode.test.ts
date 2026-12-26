import assert from "node:assert/strict";
import { test } from "node:test";
import { fitChatContext, chatContextWindow } from "./chat-context.ts";
import { SCENARIO_PROMPT, SCENARIO_ROOM, readScenarioFlag, scenarioSaves } from "./scenario-prompt.server.ts";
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
  assert.ok(SCENARIO_PROMPT.length > 20_000);
  assert.equal(buildSystemPrompt({ core: AGENT_CORE }).limit, 24000);
});

test("the protocol of a script leaves room for the talk in every model, with the longest role of a model too", () => {
  for (const custom of [false, true]) {
    const system = buildSystemPrompt({ core: "", scenario: SCENARIO_PROMPT, catalogPrompt: custom ? "" : "р".repeat(8_000), protocols: "п".repeat(1_500), runtime: "и".repeat(300) }).text;
    const ask = "Сценарий про кота, который открывает кофейню. ".repeat(30);
    const turns = [{ role: "system", content: system }, { role: "user", content: ask }];
    assert.equal(fitChatContext(turns, Math.round(chatContextWindow("any-model", custom) * SCENARIO_ROOM), 4_096), true);
    assert.equal(turns[1]!.content, ask, "the question is not cut");
  }
});
test("a script goes to the Disk only when asked", () => {
  assert.equal(scenarioSaves("Сделай сценарий про кота и сохрани на диск"), true);
  assert.equal(scenarioSaves("Сделай сценарий про кота"), false);
});
