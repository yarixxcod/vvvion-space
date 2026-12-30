import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

/** One module by itself: whatever it imports answers with an empty stand-in, for only plain functions are asked here. */
function load(path) {
  const exports = {};
  const nothing = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : nothing), apply: () => nothing, construct: () => nothing });
  new Function("exports", "require", ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, () => nothing);
  return exports;
}
const { menuOf, upOf, isCircleTab } = load("src/lib/places.ts");
const { pageTopic } = load("src/lib/ai/agent-web.ts");
const { closeLive } = load("src/lib/mobile/ai.server.ts");
const { resumeWire } = load("src/lib/ai/proxy.server.ts");

test("every section of the site has one place in the menu and one step up", () => {
  for (const tab of ["bank", "shop", "admin"]) assert.deepEqual([menuOf(tab), upOf(tab)], ["profile", "profile"], tab);
  for (const tab of ["disk", "play", "apps"]) assert.deepEqual([menuOf(tab), upOf(tab)], ["services", "services"], tab);
  for (const tab of ["chat", "feed", "services", "profile"]) assert.deepEqual([menuOf(tab), upOf(tab)], [tab, null], tab);
  assert.equal(isCircleTab("profile"), true);
  assert.equal(isCircleTab("people"), false);
});

test("a page that does not open is searched for by the words of its address", () => {
  assert.equal(pageTopic("https://www.example.com/news/2026/cats-and-heat.html"), "example.com news cats and heat");
  assert.equal(pageTopic("https://example.com/%D0%BA%D0%BE%D1%88%D0%BA%D0%B8"), "example.com кошки");
  assert.equal(pageTopic("https://example.com/%E0%A4%A"), "example.com");
});

test("an answer left half-way is closed, a job of the agent goes on", () => {
  const [half, empty, job, done] = closeLive([
    { id: "1", role: "assistant", content: "Кошки спят", live: true },
    { id: "2", role: "assistant", content: " ", live: true },
    { id: "3", role: "assistant", content: "", live: true, taskId: "t" },
    { id: "4", role: "user", content: "Почему?" },
  ]);
  assert.deepEqual([half.live, half.truncated, half.error], [undefined, true, undefined]);
  assert.equal(empty.live, undefined);
  assert.match(empty.error, /прервался/);
  assert.equal(job.live, true);
  assert.deepEqual(done, { id: "4", role: "user", content: "Почему?" });
});

test("a model that broke off goes on, and one that only thought is asked to answer", () => {
  const turns = [{ role: "system", content: "s" }, { role: "user", content: "Вопрос" }];
  assert.deepEqual(resumeWire(turns, { text: "", reason: "" }), turns);
  const rest = resumeWire(turns, { text: "Начало", reason: "" });
  assert.deepEqual(rest.map((item) => item.role), ["system", "user", "assistant", "user"]);
  assert.equal(rest[2].content, "Начало");
  const thought = resumeWire(turns, { text: "", reason: "долго думал" });
  assert.equal(thought.length, 2);
  assert.match(thought[1].content, /^Вопрос\n\n.*сразу дай готовый ответ/s);
  assert.equal(turns[1].content, "Вопрос");
});
