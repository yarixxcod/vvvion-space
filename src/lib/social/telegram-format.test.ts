import assert from "node:assert/strict";
import test from "node:test";
import { diskImages, splitMarkdown, telegramHtml } from "./telegram-format.ts";
import { taskProgressHtml } from "./telegram-task-text.ts";

test("Markdown becomes safe Telegram HTML", () => {
  assert.equal(telegramHtml("## Итог **дня**"), "<b>Итог дня</b>");
  assert.equal(telegramHtml("- **a** < b & `x<y`"), "• <b>a</b> &lt; b &amp; <code>x&lt;y</code>");
  assert.equal(telegramHtml("[Кофейня](https://a.kz/?x=1&y=\"2)"), '<a href="https://a.kz/?x=1&amp;y=&quot;2">Кофейня</a>');
  assert.equal(telegramHtml("[файл](/api/disk/abc) ![к](/api/disk/x)"), '<a href="https://vvvion.space/api/disk/abc">файл</a>');
  assert.equal(telegramHtml("[x](javascript:alert(1))"), "[x](javascript:alert(1))");
  assert.equal(telegramHtml("```js\nif (a < b) {}\n```"), '<pre><code class="language-js">if (a &lt; b) {}</code></pre>');
  assert.equal(telegramHtml("snake_case_name и 2*3*4, *курсив*"), "snake_case_name и 2*3*4, <i>курсив</i>");
  assert.equal(telegramHtml("| Зал | Цена |\n|---|---|\n| A | 10 |\n| B | 20 |"), "<b>A</b>\nЦена: 10\n\n<b>B</b>\nЦена: 20");
  assert.equal(telegramHtml("> раз\n> два"), "<blockquote>раз\nдва</blockquote>");
});

test("long answers are split without broken code and emoji", () => {
  const source = "😀".repeat(4000);
  const parts = splitMarkdown(source);
  assert.equal(parts.join(""), source);
  assert.ok(parts.every((part) => part.length <= 3_400));
  const code = splitMarkdown(`Вот\n\`\`\`py\n${"print(1)\n".repeat(900)}\`\`\`\nВсё`);
  assert.ok(code.length > 1);
  for (const part of code) assert.equal((part.match(/[\x60]{3}/g) ?? []).length % 2, 0);
  assert.deepEqual(splitMarkdown("Коротко\n\nДва"), ["Коротко\n\nДва"]);
  assert.deepEqual(diskImages("![a](/api/disk/abcdefgh1) ![b](https://evil.kz/api/disk/abcdefgh2)"), ["abcdefgh1"]);
});

test("the progress message shows the plan and the last steps", () => {
  const text = taskProgressHtml({ title: "Сравни <залы>", status: "running", plan: [{ title: "Найти", status: "done" }, { title: "Сравнить", status: "doing" }], steps: [{ id: "1", tool: "web_search", detail: "залы Алматы", status: "done", at: 0 }], createdAt: 0, finishedAt: null, canResume: false, error: "" }, 65_000);
  assert.match(text, /Сравни &lt;залы&gt;/);
  assert.match(text, /Работаю · 1\/2 · 1 мин 5 с/);
  assert.match(text, /✅ Найти\n▶️ Сравнить/);
  assert.match(text, /🔎 Поиск: залы Алматы/);
});
