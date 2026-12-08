import test from "node:test";
import assert from "node:assert/strict";
import { formatPublicResearch, makeResearchCache, type PublicResearchReport } from "./research-delivery.ts";

function report(): PublicResearchReport {
  const evidence = [
    { source: { title: "A | B", url: "https://a.example/menu", snippet: "Прочитано" }, excerpts: ["Подтверждённый фуршет | в Петербурге"] },
    { source: { title: "Второй вариант", url: "https://b.example/menu", snippet: "Прочитано" }, excerpts: ["Выездное обслуживание в Санкт-Петербурге"] },
  ];
  return { evidence, sources: evidence.map(row => row.source), summary: undefined, markdown: "raw" };
}

test("renders a grounded table rather than the raw dump or an invented ranking", () => {
  const value = report();
  value.evidence.push({ source: { title: "Fake", url: "http://unverified.example", snippet: "omitted" }, excerpts: ["omitted"] });
  const body = formatPublicResearch(value, "ru");
  assert.match(body, /Что подтверждает страница/);
  assert.ok(body.includes("A \\| B"));
  assert.match(body, /https:\/\/a\.example\/menu/);
  assert.doesNotMatch(body, /Fake|raw/);
  assert.equal(formatPublicResearch({ ...value, evidence: [] }, "ru"), "");
});

test("only reuses fresh evidence in the same account, chat, engine, and query", () => {
  let now = 0;
  const c = makeResearchCache(() => now);
  c.set("owner", "chat", "duck", "Публичная  тема", report());
  assert.ok(c.get("owner", "chat", "duck", "публичная тема"));
  assert.equal(c.get("other", "chat", "duck", "публичная тема"), undefined);
  assert.equal(c.get("owner", "other", "duck", "публичная тема"), undefined);
  assert.equal(c.get("owner", "chat", "tinyfish", "публичная тема"), undefined);
  now = 180_001;
  assert.equal(c.get("owner", "chat", "duck", "публичная тема"), undefined);
});

test("does not cache incomplete reports or a guest's evidence", () => {
  const c = makeResearchCache(() => 0);
  const value = report();
  c.set("owner", "chat", "duck", "local", { ...value, evidence: value.evidence.slice(0, 1) });
  c.set(null, "chat", "duck", "public", value);
  assert.equal(c.get("owner", "chat", "duck", "local"), undefined);
  assert.equal(c.get(null, "chat", "duck", "public"), undefined);
});
