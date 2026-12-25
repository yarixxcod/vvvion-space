import assert from "node:assert/strict";
import test from "node:test";
import { directAgentTask, moreThanLookup, searchQueries, wantsDocument } from "./intent.ts";
import { guardPublicSearchIntent, searchBrief, wantsFreshFacts } from "../search-intent-guard.ts";

const web = (text: string) => guardPublicSearchIntent([{ role: "user", content: text }], text);

test("the manner of the answer may stand before the request", () => {
  assert.deepEqual(web("С фирменным юмором найди мне лучшие спортзалы Алматы"), { lane: "web", brief: "лучшие спортзалы Алматы", target: "" });
  assert.equal(web("Бро, быстро найди мне кофейни Алматы")?.brief, "кофейни Алматы");
  assert.equal(web("Без лишних слов подбери недорогой ноутбук для учёбы")?.lane, "web");
  for (const text of ["С помощью теоремы найди длину стороны", "С моего диска найди отчёт за май", "В этом тексте найди ошибки", "Напиши фразу найди мне такси", "С юмором найди ошибку в коде", "Без интернета найди рифму к слову"])
    assert.equal(web(text), null, text);
});

test("a question about the outside world gets search even when routing missed it", () => {
  for (const text of ["Лучшие спортзалы Алматы", "Посоветуй хороший барбершоп на Абая", "Кто сейчас тренирует Кайрат?", "Где можно поиграть в падел в Алматы", "Расскажи и потом найди мне пару кафе рядом с Мега"])
    assert.equal(wantsFreshFacts(text), true, text);
  for (const text of ["Привет, как настроение", "Напиши стих про море", "Объясни теорему Пифагора", "Не ищи, скажи по памяти: лучшие фильмы", "Найди ошибку в моём предложении", "Почему функция сейчас падает", "Лучше"])
    assert.equal(wantsFreshFacts(text), false, text);
  assert.equal(searchBrief("Расскажи шутку и найди мне лучшие кафе Алматы!"), "лучшие кафе Алматы");
});

test("plain multi-step jobs start the agent, simple requests do not", () => {
  for (const text of ["Сравни 3 электросамоката до 300 тысяч тенге, нарисуй обложку и сохрани страницу на Диск", "Агент, разберись с тарифами мобильных операторов", "Проведи подробное исследование рынка кофеен Алматы",
    "Изучи конкурентов и сделай подробный отчёт", "Найди концерты на выходных и добавь лучший в календарь", "Поработай как агент и собери мне план тренировок"])
    assert.equal(directAgentTask(text), true, text);
  for (const text of ["Что такое ИИ агент?", "Как работает агент в фоне?", "Нарисуй кота", "Найди лучшие спортзалы Алматы", "Сделай таблицу умножения", "Напиши пример запроса: сравни и нарисуй картинку", "Сравни два тарифа, но не рисуй картинку", "Найди и сохрани на диск адреса аптек"])
    assert.equal(directAgentTask(text), false, text);
});

test("a request for a finished document is a job for the agent", () => {
  for (const text of ["Сделай презентацию про спортзалы Алматы", "Подготовь отчёт по продажам в pdf и word", "Преврати этот текст в презентацию", "Составь договор аренды в docx", "Make a pitch deck about our app", "Сделай три документа: план, смету и договор, все в пдф"])
    assert.equal(directAgentTask(text), true, text);
  for (const text of ["Как сделать презентацию?", "Напиши скрипт, который создаёт pdf", "Напиши слово на английском", "Что такое pdf файл", "Не делай презентацию, просто расскажи про кофе", "Напиши docker compose для сайта"])
    assert.equal(directAgentTask(text), false, text);
});

test("a file is recognised in any order of words, and a file the person only refers to is not a result", () => {
  for (const text of ["Найди мне ИИ провайдеров частных как naga.ac и api.navy и создай pdf","Найди мне ИИ провайдеров частных как naga.ac и api.navy, презентацию сделай с тарифами","Найди мне ИИ провайдеров частных как naga.ac и api.navy, нужна презентация","Найди мне ИИ провайдеров частных как naga.ac и а также navy, и презентацию","Сделай презентацию","презентацию сделай","сделай pdf","а теперь в ворде","Теперь в pdf","Можешь сделать презу про кофе?","Хочу презентацию по тарифам операторов","Сделай презентацию без картинок","Не ищи в интернете, сделай презентацию про кофе","Расскажи про кофе и сделай презентацию","Сделай из этого текста презентацию","Преврати этот pdf в презентацию","Собери цены на ноутбуки в эксель","Отчёт по продажам нужен в excel","Подготовь отчёт по продажам в pdf и word","Преврати этот текст в презентацию","Составь договор аренды в docx","Make a pitch deck about our app","I need slides about coffee","Сделай три документа: план, смету и договор, все в пдф","Сделай презентацию про API нашего сервиса","Кофе туралы презентация жаса","Найди провайдеров и оформи результат в виде слайдов","Сделай презентацию из этого pdf","Convert this to word"])
    assert.equal(wantsDocument(text), true, text);
  for (const text of ["Как сделать презентацию?","Напиши скрипт, который создаёт pdf","Напиши слово на английском","Что такое pdf файл","Не делай презентацию, просто расскажи про кофе","Напиши docker compose для сайта","Найди презентацию Apple 2026","Перескажи этот pdf","Что в этом pdf?","Найди мне pdf книгу Война и мир","Write a word that rhymes with cat","Напиши формулу для excel","Прочитай презентацию и скажи о чём она","Нужна помощь с этой презентацией","Напиши код на python для слайдов","Сделай краткий пересказ по этому pdf","Дай ссылку на сайт","Найди лучшие спортзалы Алматы","Как открыть docx?","Send me a word"])
    assert.equal(wantsDocument(text), false, text);
});

test("a search with a second half is more than a search, and named sites get their own queries", () => {
  assert.equal(moreThanLookup("Найди кафе и напиши адреса"), true);
  assert.equal(moreThanLookup("Найди лучшие кафе и рестораны Алматы"), false);
  assert.deepEqual(searchQueries("провайдеры как naga.ac и api.navy с тарифами"), ["провайдеры как naga.ac и api.navy с тарифами", "naga.ac цены тарифы", "api.navy цены тарифы"]);
  assert.deepEqual(searchQueries("кофейни Алматы", ["лучшие кофейни 2026", "Кофейни Алматы"]), ["кофейни Алматы", "лучшие кофейни 2026"]);
});
