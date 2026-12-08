import assert from "node:assert/strict";
import test from "node:test";
import { collectResearchReport } from "./research-report.ts";

const card = (site: string, title: string, snippet = "") => ({
  title, url: "https://" + site + "/services", snippet,
});
type Card = ReturnType<typeof card>;

function run({
  query, refinedQuery, batches, pages, priceTask = false, url,
}: {
  query: string; refinedQuery?: string; batches: Card[][]; pages: Record<string, string>;
  priceTask?: boolean; url?: string;
}) {
  const searches: Array<{ query: string; engine: string }> = [];
  const opened: string[] = [];
  const result = collectResearchReport({
    query, refinedQuery, priceTask, url, engine: "duck", fallback: false,
    signal: new AbortController().signal,
    progress: () => {},
    search: async (query, engine) => {
      searches.push({ query, engine });
      const sources = batches[searches.length - 1] ?? [];
      return {
        sources,
        summary: {
          requested: engine,
          query,
          used: sources.length ? [engine] : [],
          status: sources.length ? "found" : "empty",
          attempts: [],
          durationMs: 1,
          cached: false,
          checkedAt: '2026-12-08T00:00:00Z',
        },
      };
    },
    open: async url => {
      const host = new URL(url).hostname;
      opened.push(host);
      return { text: pages[host] ?? "" };
    },
  });
  return { result, searches, opened };
}

const service = "Кейтеринг в Санкт-Петербурге. Компания «Ладога» организует корпоративные фуршеты и выездные банкеты. Выездная кухня, персонал и сервировка входят в пакет.";
const secondService = "Наш кейтеринг в Петербурге доставит закуски в офис и обслужит выездные свадьбы и фуршеты. Оставьте заявку, чтобы выбрать меню и рассчитать количество порций.";
const unrelated = "Воспользуйтесь нашим сервисом и освойте экономику на примере расчета обменных курсов и покупки паевых фондов для любых бюджетов.";

test("checks fetched evidence, does not rely on keywords from search snippets", async () => {
  const { result } = run({
    query: "Найти лучшие кейтеринги в Питере, запиши в документ на диск.",
    batches: [[
      card("random.example", "Лучшие кейтеринги в Питере", "Выездное обслуживание"),
      card("moscow.example", "Кейтеринг в Москве", "Кейтеринг"),
      card("provider.example", "Ладога — выездное обслуживание"),
    ]],
    pages: {
      "random.example": unrelated + " Лицензия действует в Санкт-Петербурге.",
      "moscow.example": service.replace("Санкт-Петербурге", "Москве"),
      "provider.example": (unrelated + " ").repeat(5) + service,
    },
  });
  const report = await result;
  assert.deepEqual(report.sources.map(source => new URL(source.url).hostname), ["provider.example"]);
  assert.match(report.evidence[0]!.excerpts[0]!, /выездные банкеты/);
  assert.doesNotMatch(report.markdown, /random\.example|moscow\.example/);
});

test("reserves reads for a genuine same-engine retry after irrelevant pages", async () => {
  const first = Array.from({ length: 6 }, (_, i) => card("bad" + i + ".example", "Санкт-Петербург: кейтеринг"));
  const { result, opened, searches } = run({
    query: "Подбери лучшие кейтеринги в Питере",
    refinedQuery: "Рейтинг лучших кейтерингов Питер",
    batches: [first, [card("ladoga.example", "Ладога — фуршеты"), card("fontanka.example", "Фонтанка — банкеты")]],
    pages: { "ladoga.example": service, "fontanka.example": secondService },
  });
  assert.equal((await result).sources.length, 2);
  assert.deepEqual(searches.map(item => item.engine), ["duck", "duck"]);
  assert.notEqual(searches[0]!.query, searches[1]!.query);
  assert.match(searches[1]!.query, /Санкт-Петербург/);
  assert.equal(opened.length, 6);
});

test("supports generic cities without reusing noisy cross-city search snippets", async () => {
  const { result } = run({
    query: "Find the best caterers in Bristol",
    batches: [[card("other.example", "Caterers in Bristol"), card("local.example", "Wedding and office caterers")]],
    pages: {
      "other.example": "Our caterers are based in London. We handle office lunches, company retreats and weddings in and around London.",
      "local.example": "Bristol catering team: our caterers provide food and drinks for local weddings, company parties and community events.",
    },
  });
  assert.deepEqual((await result).sources.map(source => new URL(source.url).hostname), ["local.example"]);
});

test("price evidence must be a nearby price quote from the requested subject", async () => {
  const { result } = run({
    query: "Найди цену ксилометазолина",
    priceTask: true,
    batches: [[card("irrelevant.example", "Ксилометазолин 990 ₸"), card("price.example", "Ксилометазолин в каталоге")]],
    pages: {
      "irrelevant.example": "Шампунь по акции: 500 ₸. Проверяйте наличие у продавца.",
      "price.example": "Ксилометазолин спрей 0,1%, флакон 10 мл. Цена: 990 ₸. Наличие уточняйте в аптеке.",
    },
  });
  const report = await result;
  assert.equal(report.sources.length, 1);
  assert.match(report.markdown, /990 ₸/);
  assert.doesNotMatch(report.markdown, /500 ₸/);
});

test("preserves opening a user-specified public URL; never writes an empty evidence report", async () => {
  const direct = await run({
    query: "https://manual.example/services", url: "https://manual.example/services#chapter",
    batches: [[]], pages: { "manual.example": unrelated },
  }).result;
  assert.equal(direct.sources.length, 1);

  const empty = await run({
    query: "Найти кейтеринги в Питере", batches: [[card("random.example", "Кейтеринг")]],
    pages: { "random.example": unrelated },
  }).result;
  assert.deepEqual(empty.sources, []);
  assert.equal(empty.markdown, "");
});
