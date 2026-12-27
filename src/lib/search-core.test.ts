import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { around, findPlaces, otherKeys, rank, SEARCH_PLACES, wordsOf } from "./search-core.ts";
import { SERVICE_VIEWS } from "./service-view.ts";
import { SERVICES, servicesFor } from "./services-list.ts";

test("every service is in the one list, with a cover that exists", () => {
  assert.deepEqual([...SERVICES.map((row) => row.id)].sort(), [...SERVICE_VIEWS].sort());
  for (const row of SERVICES) assert.ok(existsSync(`public${row.cover}`), row.cover);
  assert.equal(servicesFor("ru", false).some((row) => row.id === "api"), false);
  assert.equal(servicesFor("kk", true).find((row) => row.id === "weather")?.title, "Ауа райы");
});
test("a place is found by its name, by its other name and by what it is for", () => {
  const first = (query: string) => findPlaces(query, "ru", true)[0]?.id;
  assert.equal(first("Хранил"), "disk");
  assert.equal(first("wallet"), "bank");
  assert.equal(first("доллар"), "svc-fx");
  assert.equal(first("впн"), "svc-vpn");
  assert.equal(first("змейка"), "games");
  assert.equal(findPlaces("йцукен", "ru", true).length, 0);
  assert.deepEqual(findPlaces("", "ru", false).map((row) => row.id), ["apps"]);
  assert.equal(new Set(SEARCH_PLACES.map((row) => row.id)).size, SEARCH_PLACES.length);
});
test("the wrong keyboard is turned over", () => {
  assert.equal(otherKeys("ghbdtn"), "привет");
  assert.equal(otherKeys("руддщ"), "hello");
  assert.equal(otherKeys("привет hello"), "");
  assert.equal(otherKeys("2048"), "");
});
test("the beginning of a name comes first, every word has to be there", () => {
  assert.ok(rank(["отчет"], "Отчёт за май") > rank(["отчет"], "Старый отчёт"));
  assert.ok(rank(["отчет"], "Старый отчёт") > rank(["отчет"], "Файл", "отчёт"));
  assert.equal(rank(wordsOf("отчёт июнь"), "Отчёт за май"), 0);
  assert.match(around(`${"слово ".repeat(40)}Ёлка ${"слово ".repeat(40)}`, ["елка"]), /^….*Ёлка.*…$/);
});
