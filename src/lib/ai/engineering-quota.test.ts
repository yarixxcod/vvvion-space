import assert from "node:assert/strict";
import test from "node:test";
import { buildSystemPrompt } from "./agent-prompt.ts";
import { engineeringQuotaDiscount as discount } from "./engineering-quota.ts";

const reported = { total_tokens: 1400, prompt_tokens: 1100, completion_tokens: 300 };
const snapshot = buildSystemPrompt({ core: "Настраиваемая инструкция. ".repeat(45), catalogPrompt: "Роль.", userPrompt: "Пожелания пользователя." });
const messages = (system: string, user: string = "Текст пользователя.") => ({ messages: [{ role: "system", content: system }, { role: "user", content: user }] });

test("engineering subsidy responds to edited templates but not to a model role alone", () => {
  const empty = buildSystemPrompt({ core: "", catalogPrompt: "Роль. ".repeat(100) });
  const edited = buildSystemPrompt({ core: "Короткая инструкция.", catalogPrompt: "Роль." });
  assert.equal(discount(reported, messages(empty.text), empty), 0);
  assert.ok(discount(reported, messages(edited.text), edited) > 0);
  assert.ok(discount(reported, messages(snapshot.text), snapshot) > discount(reported, messages(edited.text), edited));
});
test("does not offset user text, completions or unreported input", () => {
  assert.equal(discount(reported, messages("Иной system", snapshot.text), snapshot), 0);
  assert.equal(discount({ total_tokens: 100 }, messages(snapshot.text), snapshot), 0);
  assert.equal(discount({ total_tokens: 100, completion_tokens: 99 }, messages(snapshot.text), snapshot), 0);
  assert.ok(discount(reported, messages(snapshot.text, "Большой запрос ".repeat(100)), snapshot) <
    discount(reported, messages(snapshot.text), snapshot));
});
test("keeps the subsidy bounded to the engineering text that survived closeout", () => {
  const clipped = "Ответь по результатам.\n\n" + snapshot.text.slice(0, snapshot.engineeringStart + 65);
  const before = snapshot.text.slice(0, snapshot.engineeringStart);
  assert.ok(discount(reported, messages(clipped), snapshot) > 0);
  assert.ok(discount(reported, messages(clipped), snapshot) < discount(reported, messages(snapshot.text), snapshot));
  assert.equal(discount(reported, messages(before), snapshot), 0);
});
