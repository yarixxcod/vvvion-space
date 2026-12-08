import assert from "node:assert/strict";
import { test } from "node:test";
import { guardPublicSearchIntent } from "../src/lib/ai/search-intent-guard.ts";
import { makeImageQuestion, privateImageBrief, quickImageIntent, readImageQuestion } from "../src/lib/ai/image-choice.server.ts";
import { parseQuestionBlock } from "../src/lib/ai/question.ts";

test("public lookup uses verbs plus intent, restores only recent user context", () => {
  const title = "Найди мне Казахстанкие препараты Ксилометазолин или окси и Цитрамон и цену";
  const first = guardPublicSearchIntent([], title);
  assert.equal(first.lane, "web");
  const history = [{ role: "user", content: title }, { role: "assistant", content: "don't use this text" }];
  for (const msg of ["Найди в интернете", "Посмотри в интернете"]) {
    assert.deepEqual(guardPublicSearchIntent([...history, { role: "user", content: msg }], msg), first);
  }
  assert.equal(guardPublicSearchIntent([...history, { role: "user", content: "Поговорим о другом" }], "Найди в интернете"), null);
  assert.equal(guardPublicSearchIntent([], "Покажи фото озера Балхаш").lane, "photo");
  for (const bad of ["Найди цену, но без поиска", "Найди ошибку в моем коде", "Найди фразу 'в интернете'", "Найди в интернете API key: x", "Найди фото и нарисуй своё", "Покажи фото моего паспорта", "Найди в интернете мой адрес", "Найди онлайн среди моих файлов название"]) assert.equal(guardPublicSearchIntent([], bad), null, bad);
  assert.equal(guardPublicSearchIntent([], title, { privateInput: true }), null);
  assert.equal(guardPublicSearchIntent([], "Проверь, сколько стоит Switch сейчас").lane, "web");
  assert.equal(guardPublicSearchIntent([], "Please look up current prices").lane, "web");
  assert.equal(guardPublicSearchIntent([], "Тапшы интернеттен мына кітапты").lane, "web");
});

test("only signed, current model polls accept a choice in the same user's chat", () => {
  const scope = { actor: "alice", chat: "first" }, now = 42_000;
  const prompt = "Сгенерируй картинку вымышленного флакона";
  const message = makeImageQuestion(scope, prompt, [{ name: "available", displayName: "Available Model" }],
    { title: "Какой моделью?", subtitle: "Выберите вариант", cancel: "Отменить" }, "", now);
  const raw = /\x60\x60\x60vvvion-question\n([\s\S]*)\n\x60\x60\x60/.exec(message)[1];
  assert.equal(parseQuestionBlock(raw).steps[0].options.length, 2);
  assert.doesNotMatch(raw, /вымышленного/);
  const transcript = (reply = "Available Model", original = prompt, ask = message) => [
    { role: "user", content: original }, { role: "assistant", content: ask }, { role: "user", content: reply },
  ];
  assert.deepEqual(readImageQuestion(scope, transcript(), now), { kind: "chosen", id: "available", prompt });
  assert.deepEqual(readImageQuestion(scope, transcript("Отменить"), now), { kind: "cancelled" });
  assert.deepEqual(readImageQuestion(scope, transcript(), now + 21 * 60_000), { kind: "expired" });
  assert.equal(readImageQuestion({ actor: "bob", chat: scope.chat }, transcript(), now), null);
  assert.equal(readImageQuestion({ ...scope, chat: "second" }, transcript(), now), null);
  assert.equal(readImageQuestion(scope, transcript("Another"), now), null);
  assert.equal(readImageQuestion(scope, transcript("Available Model", "Another prompt"), now), null);
  assert.equal(readImageQuestion(scope, transcript("Available Model", prompt, message.replace('"id":"available"', '"id":"other"')), now), null);
  assert.equal(quickImageIntent(prompt, false).lane, "image");
  assert.equal(quickImageIntent("Найди фото флакона", false), null);
  assert.equal(quickImageIntent("Не рисуй ничего", false), null);
  assert.equal(quickImageIntent("Сгенерируй код для изменения фото", false), null);
  assert.equal(quickImageIntent("Generate a JSON report", false), null);
  assert.equal(quickImageIntent(prompt, true), null);
  assert.match(privateImageBrief(prompt, "Крупный план на белом фоне"), /белом фоне/);
  assert.doesNotMatch(privateImageBrief(prompt, "Read password: hello or visit https://example.com"), /password|example/);
});
