import assert from "node:assert/strict";
import { test } from "node:test";
import katex from "katex";
import { fenceAscii } from "../ascii.ts";
import { prepareMath } from "./math.ts";

const SAMPLE = [
  "Нормальный диапазон ИМТ — $18{.}5\\!-\\!24{.}9$.",
  "",
  "примерно: $$",
  "W_{\\min}=18{.}5\\times1{.}88^2\\approx65 \\\\",
  "W_{\\max}=24{.}9\\times1{.}88^2\\approx88 \\\\",
  "$$ Вы сейчас ~84 кг.",
  "",
  "потеря $5\\%$ массы уже полезна.",
].join("\n");

test("chat formulas are math, not an ascii drawing", () => {
  const fenced = fenceAscii(SAMPLE);
  assert.equal(fenced.includes("```ascii"), false);
  const prepared = prepareMath(fenced);
  const block = prepared.slots.find((slot) => slot.display);
  const inline = prepared.slots.filter((slot) => !slot.display);
  assert.ok(block);
  assert.equal(inline.length, 2);
  assert.match(block.tex, /\\begin\{aligned\}/);
  assert.ok(inline.some((slot) => /18\{\.\}5/.test(slot.tex)));
  assert.ok(inline.some((slot) => /\\%/.test(slot.tex)));
  assert.equal(prepared.text.includes("$$"), false);
  for (const slot of prepared.slots) {
    const html = katex.renderToString(slot.tex, { throwOnError: true, displayMode: slot.display });
    assert.match(html, /katex/);
  }
});

test("a bold list is markdown, not a clipped drawing", () => {
  const text = ["*   **Цветение:** Озеро станет ярко-зелёным из-за ила", "*   **Заиливание:** Огромное количество отмерших водорослей"].join("\n");
  const fenced = fenceAscii(text);
  assert.equal(fenced.includes("```"), false);
  assert.match(fenced, /\*\*Цветение:\*\*/);
});

test("prices stay text and a drawing stays a drawing", () => {
  const price = prepareMath("Билет стоит $18 и ещё $24.");
  assert.equal(price.slots.length, 0);
  const art = ["┌──┐", "│ok│", "└──┘"].join("\n");
  assert.match(fenceAscii(art), /```ascii/);
});

test("html with dense css stays a code fence", () => {
  const body = ["<!DOCTYPE html>", "<style>", ":root { --bg: #fdf8f3; }", "* { margin: 0; padding: 0; box-sizing: border-box; }", "body { color: #222; }", "</style>"].join("\n");
  const open = "```html\n" + body;
  assert.equal(fenceAscii(open).includes("```ascii"), false);
  assert.match(fenceAscii(open), /```html/);
  const closed = open + "\n```\n";
  assert.equal(fenceAscii(closed).includes("```ascii"), false);
  assert.match(fenceAscii(closed), /```html/);
});

test("fraction expressions in text and table cells are inline math", () => {
  const source = "Считаем $Z/A$ аддитивно и $β \u2248 0.88$.\n\n| Материал | $Z/A$ |\n| --- | --- |\n| Бетон | 0,5 |";
  const prepared = prepareMath(source);
  assert.deepEqual(prepared.slots.map(({tex, display, raw}) => ({tex, display, raw})), [
    { tex: "Z/A", display: false, raw: "$Z/A$" },
    { tex: "β ≈ 0.88", display: false, raw: "$β ≈ 0.88$" },
    { tex: "Z/A", display: false, raw: "$Z/A$" },
  ]);
  assert.match(prepared.text, /\| Материал \| @@MATH2@@ \|/);
  for (const {tex} of prepared.slots) assert.match(katex.renderToString(tex, {throwOnError:true,strict:"ignore"}), /katex/);
});

test("the concrete composition from the mobile report renders, even with an ungrouped text and double subscript", () => {
  const source = String.raw`$$\left(\frac{Z}{A}\right)_\text{бетон} \approx 0{,}50 \qquad \left(\frac{Z}{A}\right)_\text{Al} = 0{,}482 \qquad \left(\frac{Z}{A}\right)_\text{CH}_2 = 0{,}571$$`;
  const prepared = prepareMath(source);
  assert.equal(prepared.slots.length, 1);
  assert.match(prepared.slots[0]!.tex, /_\{\\text\{CH\}_2\}/);
  assert.equal(prepared.slots[0]!.raw, source);
  const html = katex.renderToString(prepared.slots[0]!.tex, { displayMode: true, throwOnError: true, strict: "ignore" });
  assert.match(html, /katex-display/);
  assert.doesNotMatch(html, /katex-error/);
});

test("works around escaped currency, multi-backtick examples and open or long Markdown fences", () => {
  const code = ["~~~~md", "$x$", "~~~", "$y$", "~~~~", "$a$", "`` `$f$` `` $b$", "````md", "$c$", "```", "$d$"].join("\n");
  const fenced = prepareMath(code);
  assert.deepEqual(fenced.slots.map(slot => slot.tex), ["a", "b"]);
  assert.match(fenced.text, /~~~~md\n\$x\$\n~~~\n\$y\$\n~~~~/);
  assert.match(fenced.text, /````md\n\$c\$\n```\n\$d\$/);
  const money = prepareMath(String.raw`Budget: $18 and $24. Range: $10–$20. Price \$50. Formula: $x + y$.`);
  assert.deepEqual(money.slots.map(slot => slot.tex), ["x + y"]);
  assert.match(money.text, /\$18 and \$24/);
  assert.match(money.text, /\\\$50/);
});
