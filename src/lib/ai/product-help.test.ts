import assert from "node:assert/strict";
import test from "node:test";
import { productHelpNote } from "./product-help.ts";

test("ordinary replies have a compact service map without expanded help", () => {
  const help = productHelpNote("Как испечь хлеб?");
  assert.match(help, /Круг → Чаты/u);
  assert.match(help, /«Пройти обучение».*экскурсия/u);
  assert.doesNotMatch(help, /Дополнительные сведения/u);
  assert.ok(help.length < 1200);
});

test("explicit product questions and short follow-ups get the factual detailed guide", () => {
  for (const [latest, previous] of [
    ["Где настройки ВВион?", ""],
    ["What can I do in VVVion Space?", ""],
    ["А можно запустить код?", "Что умеет Фордж?"],
    ["Где на этом сайте настроить уведомления?", ""],
    ["Как получить Вубли?", ""],
  ]) {
    const help = productHelpNote(latest, previous);
    assert.match(help, /Forge.*\/forge/u);
    assert.match(help, /не выдумывай цену/u);
    assert.doesNotMatch(help, /Как получить Вубли\?/u, "never echo user input into the system prompt");
    assert.ok(help.length < 2600);
  }
});
