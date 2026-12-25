import assert from "node:assert/strict";
import test from "node:test";
import { AI_NOTE, aiCommand, CODE_FILE, deskPrompt, peekable, roomTranscript, splitAiNote, VOICE_FILE } from "../src/lib/social/circle-desk-core.ts";

test("/ai asks about the chat only when it is a command", () => {
  assert.equal(aiCommand("/ai"), "");
  assert.equal(aiCommand("  /ai кратко перескажи "), "кратко перескажи");
  assert.equal(aiCommand("/ии что решили?"), "что решили?");
  for (const text of ["/aidan привет", "см. /ai", "/a", "ai"]) assert.equal(aiCommand(text), null);
});

test("an answer put into the chat keeps its mark and its words", () => {
  assert.deepEqual(splitAiNote(`${AI_NOTE}\nИтог\nдва`), { ai: true, text: "Итог\nдва" });
  assert.deepEqual(splitAiNote(`Смотри: ${AI_NOTE}`), { ai: false, text: `Смотри: ${AI_NOTE}` });
});

test("files are sorted by what they are", () => {
  const voice = new RegExp(VOICE_FILE, "i");
  const code = new RegExp(CODE_FILE, "i");
  assert.ok(voice.test("voice.webm") && voice.test("Запись.OGG") && !voice.test("invoice.pdf") && !voice.test("song.mp3"));
  assert.ok(code.test("ssh-fix-commands.txt") && code.test("nginx.conf") && !code.test("budget.pdf") && !code.test("archive.zip"));
  assert.ok(peekable("a", "text/plain") && !peekable("photo.png", "image/png"));
});

test("the model gets the latest messages that fit, in order", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ name: "Анна", body: `сообщение ${i}`, at: "01.01 10:00", files: i === 49 ? "budget.pdf" : null }));
  const text = roomTranscript(rows, 400);
  assert.ok(text.length <= 400);
  assert.ok(text.endsWith("сообщение 49 [файлы: budget.pdf]"));
  assert.ok(text.indexOf("сообщение 47") < text.indexOf("сообщение 48"));
  assert.equal(roomTranscript([{ name: "A", body: " ", at: "x", files: null }]), "");
  assert.match(deskPrompt("ru", false), /данные/);
});
