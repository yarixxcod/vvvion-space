import assert from "node:assert/strict";
import { test } from "node:test";
import { isResearchFormatFollowup, markResearchFollowup, resolveResearchFollowup } from "./research-followup.ts";

const first = "Найти лучшие кейтеринги в Питере, запиши в документ на диск";
const followup = "Напиши просто текст, составь таблицы";
const asst = { role: "assistant", content: "Частичные результаты. https://untrusted.example/search?q=SECRET", search: { status: "found" } };
const history = (question = first, ask = followup) => [{role:"user", content:question}, asst, {role:"user", content:ask}];

test("rechecks the public topic on the exact Russian formatting follow-up, without assistant URLs or storage details", () => {
  assert.deepEqual(resolveResearchFollowup(history(), followup), { query: "лучшие кейтеринги в Питере" });
  assert.deepEqual(resolveResearchFollowup(history().slice(0, -1), followup), { query: "лучшие кейтеринги в Питере" });
  assert.deepEqual(resolveResearchFollowup(history("Find caterers in Saint Petersburg and save to my drive", "Make a table"), "Make a table"), { query: "caterers in Saint Petersburg" });
});

test("a formatting request without prior adjacent public research is not a search", () => {
  assert.equal(resolveResearchFollowup(history("Расскажи о Кейтеринге"), followup), null);
  assert.equal(resolveResearchFollowup([{role:"user", content:first}, {role:"user", content:followup}], followup), null);
  assert.equal(resolveResearchFollowup(history("Найди фото кейтеринга в Питере"), followup), null);
  assert.equal(resolveResearchFollowup(history("Найди лучшие кейтеринги в моём файле"), followup), null);
});

test("URLs, keys, archived or quoted requests, other duties and negative consent cannot turn into a query", () => {
  for (const prior of [
    "Найди лучшие кейтеринги по адресу https://website.com",
    "Найди лучшие кейтеринги на private.example",
    "«Найти лучшие кейтеринги в Питере»",
    "Найди лучшие кейтеринги используя пароль qwerty",
    "Найди лучшие кейтеринги не используй поиск",
    "Найди лучшие кейтеринги, сохрани на внешний сервер",
  ]) assert.equal(resolveResearchFollowup(history(prior), followup), null, prior);
  for (const ask of [
    "Составь таблицу, не ищи в интернете",
    "Напиши просто текст, без поиска",
    "Составь таблицу и запиши её на диск",
    "Составь таблицу о моих сообщениях",
  ]) assert.equal(isResearchFormatFollowup(ask), false, ask);
});

test("UI only marks when its immediately prior assistant reply actually had evidence", () => {
  assert.equal(markResearchFollowup(history(), followup), true);
  assert.equal(markResearchFollowup([history()[0], {...asst, search:undefined}, history()[2]], followup), false);
  assert.equal(markResearchFollowup([history()[0], {...asst, search:undefined, sources:["not forwarded"]}, history()[2]], followup), true);
  assert.equal(markResearchFollowup([history()[0], {...asst, live:true}, history()[2]], followup), false);
  assert.equal(markResearchFollowup([{...history()[0], files:[{}]}, asst, history()[2]], followup), false);
  assert.equal(markResearchFollowup([history()[0], asst, {...history()[2], files:[{}]}], followup), false);
});
