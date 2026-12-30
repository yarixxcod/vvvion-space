import assert from "node:assert/strict";
import test from "node:test";
import { BODIES, lookCode, lookItem, LookReader, LOOK_PROMPT, MOST_PARTS, outline, roomOf, settle, spanOf } from "./look-core.ts";

test("an outline is read, made absolute and kept in the field", () => {
  assert.equal(outline("M10 10l20,0v20h-20z"), "M 10 10 L 30 10 L 30 30 L 10 30 Z");
  assert.equal(outline("m10-5 10 10c1 1 2 2 3 3"), "M 10 -5 L 20 5 C 21 6 22 7 23 8");
  assert.equal(outline("M0 0A5 5 0 1 0 300 40Z"), "M 0 0 A 5 5 0 1 0 150 40 Z");
  for (const bad of ["", "L1 1", "M1", "M0 0", "M0 0 L url(#x) 3", "M0 0L1e9 3", "M0 0X4 4", '"/><script>', 5, null]) assert.equal(outline(bad), null, String(bad));
  assert.equal(outline(`M0 0${"L1 1".repeat(200)}`), null);
  for (const [name, d] of Object.entries(BODIES)) { const span = spanOf(outline(d)!); assert.ok(span.bottom >= 94 && span.right - span.left >= 70, name); }
});

test("only what is known gets through", () => {
  assert.equal(lookItem({ k: "part", at: "front", t: "path", d: "M0 0L5 5", fill: "url(#a)" }), null);
  assert.deepEqual(lookItem({ k: "part", at: "nowhere", t: "circle", x: 999, y: "20", r: 500, fill: "#FFF", onclick: "x", move: "spin" }), { k: "part", at: "front", fill: "#ffffff", move: "spin", px: 60, py: 60, t: "oval", x: 150, y: 20, rx: 70, ry: 70 });
  assert.equal(lookItem({ k: "body", d: "M0 0L10 0L10 10Z" }), null, "too small to have a face");
  assert.equal(lookItem({ k: "script" }), null);
  assert.deepEqual(lookItem({ k: "name", text: " <b>Кот\u0007 " }), { k: "name", text: "bКот" });
});

test("the example of the prompt is a whole look, in any pieces and with any words around", () => {
  const example = LOOK_PROMPT.slice(LOOK_PROMPT.indexOf('EXAMPLE for'));
  const whole = new LookReader();
  whole.push(`Вот код:\n\`\`\`json\n${example}\n\`\`\``);
  const lines = example.split("\n").filter((line) => line.startsWith("{")).length;
  assert.equal(whole.code.length, lines, "every line of the example is right");
  assert.ok(whole.good); assert.equal(whole.title, "Fox in a scarf");
  const slow = new LookReader();
  for (const char of example) slow.push(char);
  assert.deepEqual(slow.code, whole.code);
  const list = new LookReader();
  list.push(JSON.stringify(whole.code));
  assert.deepEqual(list.code, whole.code);
  const wrapped = new LookReader();
  wrapped.push(JSON.stringify({ look: whole.code }));
  assert.deepEqual(wrapped.code, whole.code);
  assert.deepEqual(lookCode(JSON.parse(JSON.stringify(settle(whole.code)))), settle(whole.code), "what is stored is read back the same");
});

test("a refusal, a flood and a brace in a name", () => {
  const no = new LookReader(); no.push('{"k":"refuse"}');
  assert.ok(no.refused && !no.good);
  const many = new LookReader();
  for (let n = 0; n < 200; n++) many.push('{"k":"part","t":"oval","x":1,"y":1,"r":2,"fill":"#fff"}');
  assert.equal(many.code.length, MOST_PARTS);
  const odd = new LookReader(); odd.push('{"k":"name","text":"a } \\" {"}{"k":"skin","middle":"#123456"}');
  assert.equal(odd.code.length, 2);
  for (const junk of [null, 4, "x", { a: 1 }, [[[]]]]) assert.deepEqual(lookCode(junk), []);
});

test("a face is seen on any skin", () => {
  const black = settle(lookCode([{ k: "skin", middle: "#111111" }, { k: "eyes", kind: "round", color: "#000000" }, { k: "mouth", color: "#111111" }]));
  assert.ok(black.some((item) => item.k === "eyes" && item.color === "#fff3dc") && black.some((item) => item.k === "mouth" && item.color === "#fff3dc"));
  const patched = settle(lookCode([{ k: "skin", middle: "#111111" }, { k: "part", at: "skin", t: "oval", x: 60, y: 66, rx: 34, ry: 26, fill: "#ffffff" }, { k: "eyes", kind: "round", color: "#000000" }]));
  assert.ok(patched.some((item) => item.k === "eyes" && item.color === "#000000"), "a white mask keeps black eyes");
});

test("a dark one stands in a lighter room", () => {
  assert.deepEqual(roomOf("#ffbb77", "#994411"), ["#ffbb77", "#994411"]);
  assert.deepEqual(roomOf("#000000", "#000000"), ["#6e6b82", "#3b3853"]);
});
