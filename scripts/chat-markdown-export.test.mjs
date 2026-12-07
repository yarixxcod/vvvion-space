import assert from "node:assert/strict";
import test from "node:test";
import "./alias-register.mjs";
const { chatMarkdown, chatExportStem } = await import("../src/lib/ai/chat-markdown-export.ts");

const question = "Формула $Z/A$, далее код:  \nновая строка";
const code = ["```text", "[[reaction:heart]]", "\\frac{Z}{A}", "```"].join("\n");
const answer = ["Бетон: $Z/A$  ", "", code, ""].join("\n");
const cardFence = [
  "```vvvion-card", "<table><caption>Состав</caption><thead><tr><th>Элемент</th></tr></thead>",
  "<tbody><tr><td>Кислород</td></tr></tbody></table>", "```",
].join("\n");

test("chat Markdown exports only transcript, preserves formulas/code and keeps visual as a Markdown table or inert HTML source", () => {
  const chat = { title: "Тест / формула", messages: [
    { role: "user", content: question, id: "internal-message-id" },
    { role: "assistant", content: answer, reasoning: "private thought", apiKey: "private token", providerName: "private provider" },
    { role: "assistant", content: cardFence + "\n\n[[reaction:sparkles]]" },
    { role: "assistant", content: "```vvvion-card\n<div><p>Карточка</p></div>\n```" },
    { role: "assistant", content: "", error: "private internal provider error" },
    { role: "system", content: "private instructions" },
  ] };
  const file = chatMarkdown(chat, "ru");
  assert.equal(file.filename, "тест-формула.md");
  assert.ok(file.content.includes("## Вы\n\n" + question));
  assert.ok(file.content.includes(answer));
  assert.ok(file.content.includes("\n| Элемент |"));
  assert.ok(file.content.includes("| Кислород |"));
  assert.ok(file.content.includes("\n```html\n<div><p>Карточка</p></div>"));
  assert.ok(!file.content.includes("[[reaction:sparkles]]"));
  assert.ok(!file.content.includes("private"));
  assert.ok(!file.content.includes("internal-message-id"));
});

test("export localizes roles without treating user text or the title as a control channel", () => {
  const chat = { title: "Title\n# Other", messages: [{ role: "user", content: "literal\n\n[[reaction:heart]]" }] };
  assert.equal(chatMarkdown(chat, "en").content, "# Title \\# Other\n\n## You\n\nliteral\n\n[[reaction:heart]]\n\n");
  assert.match(chatMarkdown(chat, "kk").content, /## Сіз/);
  assert.equal(chatExportStem("CON"), "vvvion-con");
  assert.equal(chatExportStem("../../"), "vvvion-chat");
  assert.equal(chatExportStem("  Қазақша атау !!! "), "қазақша-атау");
  assert.equal(Array.from(chatExportStem("а".repeat(80))).length, 64);
});
