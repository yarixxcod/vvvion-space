import assert from "node:assert/strict";
import test from "node:test";
import { chatReactionIds, chatReactions, peelModelReaction, peelQuestionLike } from "./question-like.ts";

test("a trailing like mark is hidden and remembered", () => {
  const peeled = peelQuestionLike("Хороший вопрос.\n[[like]]");
  assert.equal(peeled.like, true);
  assert.equal(peeled.text, "Хороший вопрос.");
  assert.equal(peeled.text.includes("like"), false);
});

test("an ordinary answer is left untouched", () => {
  const text = "Просто ответ.";
  assert.deepEqual(peelQuestionLike(text), { text, like: false });
});

test("a half-written like mark stays out of the answer", () => {
  const peeled = peelQuestionLike("Смотрю дальше\n[[lik");
  assert.equal(peeled.like, false);
  assert.equal(peeled.text, "Смотрю дальше");
});

test("all known standalone reactions stay out of the answer", () => {
  for (const reaction of chatReactionIds) {
    assert.deepEqual(peelModelReaction("Answer.\n\n[[reaction:" + reaction + "]]"), { text: "Answer.", reaction });
  }
});

test("partial, unknown and duplicate reactions never become metadata", () => {
  assert.deepEqual(peelModelReaction("Answer.\n[[reaction:spa", true), { text: "Answer." });
  assert.deepEqual(peelModelReaction("Answer.\n[[reaction:other]]"), { text: "Answer." });
  assert.deepEqual(peelModelReaction("Answer.\n[[reaction:wow]]\n[[like]]\n[[reaction:heart]]"), { text: "Answer." });
  for (const text of ["Inline \x60[[reaction:heart]]\x60", "~~~text\n[[reaction:heart]]", "Answer.\n    [[reaction:heart]]", "See [[reference]] here"]) {
    assert.deepEqual(peelModelReaction(text), { text });
  }
  assert.deepEqual(chatReactions(["wow", "wow", "thumbs", "unknown"]), ["thumbs", "wow"]);
});

test("legacy inline suffix is removed without turning literal code into a vote", () => {
  assert.deepEqual(peelModelReaction("Привет! Чем помочь? [[like]]"), { text: "Привет! Чем помочь?", reaction: "heart" });
  assert.deepEqual(peelModelReaction("Example \x60literal [[like]]"), { text: "Example \x60literal [[like]]" });
  assert.deepEqual(peelModelReaction("~~~md\nExample [[like]]"), { text: "~~~md\nExample [[like]]" });
});

test("streams ordinary text immediately without leaking fragmented reaction metadata", async () => {
  const { ModelReactionGate } = await import("./question-like.ts");
  const gate = new ModelReactionGate();
  assert.equal(gate.push("Первая фраза."), "Первая фраза.");
  let tail = "";
  for (const char of "\n\n[[reaction:sparkles]]\n") tail += gate.push(char);
  assert.equal(tail, "\n\n");
  assert.deepEqual(gate.finish(), { text: "", reaction: "sparkles" });
});

test("keeps literal fenced examples; hides premature, incomplete, unknown and duplicate markers", async () => {
  const { ModelReactionGate } = await import("./question-like.ts");
  const cases = [
    ["~~~md\n[[reaction:heart]]\n~~~\n", "~~~md\n[[reaction:heart]]\n~~~\n"],
    ["Content [[reaction:spa", "Content "],
    ["Code \x60[[reaction:heart]]\x60 stays", "Code \x60[[reaction:heart]]\x60 stays"],
    ["A [list[0]] and [[1, 2], [3]]", "A [list[0]] and [[1, 2], [3]]"],
    ["Content\n[[reaction:spa", "Content\n"],
    ["Content\n[[reaction:heart]]\n[[reaction:wow]]", "Content\n"],
    ["Content\n[[reaction:invalid]]", "Content\n"],
    ["ordinary [link](#here)\n[[reference]]", "ordinary [link](#here)\n[[reference]]"],
  ];
  for (const [input, expected] of cases) {
    const gate = new ModelReactionGate();
    const text = [...input].map(char => gate.push(char)).join("");
    const end = gate.finish();
    assert.equal(text + end.text, expected);
    assert.equal(end.reaction, undefined);
  }
});

test("a marker put into a sentence, before the text or under another name is a reaction, not words", async () => {
  const { ModelReactionGate } = await import("./question-like.ts");
  const cases: [string, string, string | undefined][] = [
    ["Но ты же не за этим пришёл, да? [[reaction:heart]]", "Но ты же не за этим пришёл, да?", "heart"],
    ["Отчёт писать не собираюсь.[[reaction:thumbs]]", "Отчёт писать не собираюсь.", "thumbs"],
    ["[[reaction:wow]] Ничего себе!", "Ничего себе!", "wow"],
    ["[[reaction:laugh]]\nСмешно.", "Смешно.", "laugh"],
    ["Ого.\n[[reaction: thumbs_up ]]", "Ого.", "thumbs"],
    ["Спасибо!\n\n[[reaction:❤️]]", "Спасибо!", "heart"],
    ["Так [[reaction:sparkles]] и сделаем.", "Так  и сделаем.", undefined],
  ];
  for (const [input, text, reaction] of cases) {
    const peeled = peelModelReaction(input);
    assert.deepEqual([peeled.text.trim(), peeled.reaction], [text, reaction], input);
    const gate = new ModelReactionGate();
    const shown = [...input].map((char) => gate.push(char)).join("");
    const end = gate.finish();
    assert.deepEqual([(shown + end.text).trim(), end.reaction], [text, reaction], input);
  }
  assert.equal(peelModelReaction("Да? [[reaction:he", true).text, "Да?");
});
