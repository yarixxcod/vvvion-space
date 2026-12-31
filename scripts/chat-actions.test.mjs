import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { directAct } from "../src/lib/ai/tasks/intent.ts";
import { readSemanticPlan } from "../src/lib/ai/semantic-plan.ts";
import { ruleWords } from "../src/lib/calendar/rrule.ts";
import { zoned } from "../src/lib/calendar/time.ts";
import { runCalendarTool } from "../src/lib/calendar/tools.ts";
import * as calc from "../src/lib/ai/calc.ts";
import * as fx from "../src/lib/fx/parse.ts";
import * as weather from "../src/lib/weather/parse.ts";

test("a plain order about the calendar starts a job, a talk about it does not", () => {
  for (const ask of ["Добавь в календарь встречу завтра в 15:00", "Напомни мне завтра в 9 позвонить маме", "Пожалуйста, напомни через 2 часа выключить духовку", "Удали из календаря стоматолога", "Перенеси йогу в календаре на пятницу".replace("в календаре", "в календарь"), "Remind me tomorrow to call Ann", "Февраль 2027, ежедневно, 13:00 просто напоминание \"делай документы\"", "Напоминание каждый понедельник: планёрка"])
    assert.equal(directAct(ask), true, ask);
  for (const ask of ["Напомни, что такое интеграл", "Как добавить событие в календарь?", "Не добавляй в календарь ничего завтра", "Почему ты не можешь добавить событие в календарь?", "Что у меня завтра?", "Какие у меня напоминания на завтра?", "Напоминание это событие или отдельная вещь", "«Добавь в календарь встречу завтра» — переведи на английский", "Напиши сценарий, где герой говорит: напомни мне завтра"])
    assert.equal(directAct(ask), false, ask);
});

test("a repeated reminder is told in plain words", () => {
  assert.equal(ruleWords("FREQ=DAILY;COUNT=28"), "каждый день, всего раз: 28");
  assert.equal(ruleWords("FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270228"), "каждую неделю, пн, чт, до 28.02.2027");
});

test("the plan may join private things that are only read", () => {
  assert.deepEqual(readSemanticPlan('{"lane":"calendar","also":["disk_read","web","calendar","act"]}', "Что завтра и где файл договора?").also, ["disk_read"]);
  assert.equal(readSemanticPlan('{"lane":"web","brief":"концерт","also":["disk_read"]}', "концерт").also, undefined);
  assert.equal(readSemanticPlan('{"lane":"act"}', "Напиши Айгерим завтра в 9").lane, "act");
});

test("nine o'clock without a zone is nine where the person lives", async () => {
  assert.equal(zoned("2027-01-05T09:00", "Asia/Almaty"), "2027-01-05T04:00:00.000Z");
  assert.equal(zoned("2027-01-05T09:00:00Z", "Asia/Almaty"), "2027-01-05T09:00:00Z");
  assert.equal(zoned("2027-13-05", "Asia/Almaty"), "2027-13-05");
  let made;
  const api = { create: async (_user, input) => { made = input; return { id: "e", title: input.title, startsAt: input.starts_at, endsAt: input.ends_at, tz: input.tz }; } };
  await runCalendarTool("u", "calendar_create", { title: "День рождения", starts_at: "2027-01-05", all_day: true }, api, "Europe/Moscow");
  assert.deepEqual([made.starts_at, made.ends_at, made.tz], ["2027-01-04T21:00:00.000Z", "2027-01-05T21:00:00.000Z", "Europe/Moscow"]);
});

test("weather, rates, sums and the search answer in facts or say what is wrong", async () => {
  const asked = [];
  const deps = {
    "@/lib/ai/calc": calc, "@/lib/fx/parse": fx, "@/lib/weather/parse": weather,
    "@/lib/fx/service": { fetchFx: async (base) => ({ base, date: "2026-12-31", quotes: [{ code: "KZT", perBase: 500 }, { code: "RUB", perBase: 80 }] }) },
    "@/lib/weather/service": { fetchWttr: async (city) => { if (city === "Нигде") throw new Error("Город не нашёлся"); return { city, place: city, temp: -3, feels: -8, code: 113, desc: "Ясно", wind: 5, humidity: 60, precip: 0, hours: [], days: [{ label: "сегодня", date: "2026-12-31", max: 0, min: -9, code: 113, hours: [{ label: "9", temp: -5, code: 113, rain: 20 }] }] }; } },
    "@/lib/social/search-all.server": { searchAll: async (...args) => { asked.push(args); return { groups: [{ kind: "posts", items: [{ title: "Запись", note: "Аня", path: "/c/feed?post=1" }] }] }; } },
  };
  const js = ts.transpileModule(readFileSync("src/lib/ai/everyday-tools.server.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const made = {};
  new Function("require", "exports", js)((id) => { assert.ok(id in deps, id); return deps[id]; }, made);
  const pack = made.everydayTools("owner");
  const call = async (name, args) => JSON.parse(await pack.invoke(name, args));
  assert.equal((await call("calculate", { expression: "2+2*2" })).value, 6);
  assert.deepEqual((await call("exchange_rates", { from: "USD", to: "KZT", amount: 20 })).rates, [{ to: "KZT", rate: 500, total: 10000 }]);
  assert.match((await call("exchange_rates", { from: "GBP" })).error, /USD/);
  assert.equal((await call("weather", { city: "Алматы" })).days[0].rain_percent, 20);
  assert.equal((await call("weather", { city: "Нигде" })).error, "Город не нашёлся");
  assert.equal((await call("search_vvvion", { query: "билеты", where: "feed" })).found.length, 1);
  // The ordinary chat has no way into the conversations.
  assert.ok((await call("search_vvvion", { query: "билеты", where: "chats" })).error);
  assert.deepEqual(asked, [["owner", "билеты", "posts"]]);
});
