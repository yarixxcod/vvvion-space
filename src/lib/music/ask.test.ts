import assert from "node:assert/strict";
import test from "node:test";
import { isMood, musicAsk, namedBy } from "./ask.ts";

test("an order to play is told from the other things that are switched on", () => {
  for (const text of ["включи что-то грустное", "Включи что-нибудь весёлое!", "поставь музыку для тренировки", "можешь включить грустную музыку?", "play some jazz", "Ну включи мне рок", "врубай фонк"]) {
    const ask = musicAsk(text);
    assert.ok(ask?.kind === "wish" && ask.sure && isMood(ask.text), text);
  }
  for (const text of ["включи мою волну", "Включи музыку", "включи волну", "поставь какую-нибудь песню", "включи мою музыку"]) assert.deepEqual(musicAsk(text), { kind: "wave" }, text);
  for (const text of ["включи мои лайки", "включи любимые треки", "Поставь любимое"]) assert.deepEqual(musicAsk(text), { kind: "liked" }, text);
  assert.deepEqual(musicAsk("включи Кино"), { kind: "wish", text: "Кино", sure: false });
  assert.deepEqual(musicAsk("поставь песню «Группа крови»"), { kind: "wish", text: "Группа крови", sure: true });
  for (const text of ["включи будильник на 7", "поставь таймер", "включи свет", "включи тёмную тему", "как включить музыку в машине", "включи в список молоко", "напиши песню о лете", "включи агента", "поставь игру на паузу", "включи поиск", "расскажи про Кино", "включи\nкод"]) assert.equal(musicAsk(text), null, text);
});

test("a name has to be found as it was said", () => {
  const songs = [{ artist: "Кино", title: "Группа крови" }, { artist: "Земфира, Мумий Тролль", title: "Хочешь?" }, { artist: "Сплин", title: "Грустное" }];
  assert.deepEqual(namedBy("кино", songs), { artist: "кино" });
  assert.deepEqual(namedBy("мумий тролль", songs), { artist: "мумий тролль" });
  assert.deepEqual(namedBy("кино группа крови", songs), { song: songs[0] });
  assert.deepEqual(namedBy("хочешь", songs), { song: songs[1] });
  assert.equal(namedBy("чайник", songs), null);
  assert.equal(namedBy("крови", songs), null);
});
