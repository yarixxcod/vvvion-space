import assert from "node:assert/strict";
import test from "node:test";
import { splitChatCards, stripChatCards } from "../src/lib/ai/chat-card-fences.ts";
import { exportChatCards, parseChatCard } from "../src/lib/ai/chat-cards.ts";

const html = '<section class="grid"><div class="metric"><strong class="value">42</strong><small class="label">Items</small></div></section>';
const card = source => ["```vvvion-card", source, "```"].join("\n");

test("standalone cards remain separate from neighboring chat text and normal HTML fences", () => {
  const code = "```html\n<div>HTML example</div>\n```";
  const nested = "````md\n" + card(html) + "\n````";
  const text = [code, nested, card(html), "After"].join("\n\n");
  const parts = splitChatCards(text);
  assert.deepEqual(parts.map(part => part.kind), ["markdown", "card", "markdown"]);
  assert.match(parts[0].text, /HTML example/);
  assert.match(parts[0].text, /vvvion-card/);
  assert.equal(parts[1].html.trim(), html);
  assert.equal(parts[1].closed, true);
  assert.match(parts[2].text, /After/);
  assert.match(stripChatCards(text), /HTML example/);
  assert.match(stripChatCards(text), /After/);
  assert.ok(!stripChatCards(card(html)).includes("Items"));
});

test("incomplete cards never reveal raw source in copy or export", () => {
  const text = "Before\n\n~~~vvvion-card\r\n" + html;
  const parts = splitChatCards(text);
  assert.equal(parts[1].closed, false);
  assert.equal(stripChatCards(text).trim(), "Before");
  assert.notEqual(exportChatCards(text), text);
  assert.doesNotMatch(exportChatCards(text), /<section/);
});

test("HTML vocabulary maps to inert app presets and preserves native table nodes", () => {
  const nodes = parseChatCard(html);
  assert.equal(nodes[0].tag, "section");
  assert.deepEqual(nodes[0].presets, ["grid"]);
  const exported = exportChatCards(card('<table><caption>Summary</caption><tr><th>Value</th></tr><tr><td>7</td></tr></table>'));
  assert.match(exported, /\*\*Summary\*\*\n\n\| Value \|\n\| --- \|\n\| 7 \|/);
  assert.match(exportChatCards(card('<table><tr><td>Irregular</td></tr></table>')), /<td>Irregular<\/td>/);
  assert.match(exportChatCards(card('<table><tr><th>Title</th></tr><tr><td>Pipe | text</td></tr></table>')), /Pipe \\\| text/);
  assert.match(exportChatCards(card(html)), /class="vv-card-grid"/);
  assert.match(exportChatCards(card('<p>Literal ``` marker &amp; example</p>')), /````html/);
});

test("non-preset classes, attributes, elements, foreign HTML and excessive content are rejected", () => {
  for (const bad of [
    '<div class="other">Unsupported</div>',
    '<div style="color:red">Unsupported</div>',
    '<p title="caption">Unsupported</p>',
    '<article>Unsupported</article>',
    '<svg><text>Unsupported</text></svg>',
    '<div>'.repeat(13) + 'Too deep' + '</div>'.repeat(13),
    '<p>Я</p>'.repeat(2000),
    '<p>Many elements</p>'.repeat(200),
  ]) {
    assert.equal(parseChatCard(bad), null);
    assert.doesNotMatch(exportChatCards(card(bad)), /<\w/);
  }
  const repeated = Array.from({ length: 5 }, () => card(html)).join("\n\n");
  assert.equal(splitChatCards(repeated).filter(part => part.kind === "card" && part.overflow).length, 1);
});

test("a titled table in an ordinary visual wrapper retains its heading in GFM", () => {
  const answer = '```vvvion-card\n<section class="summary"><h3>Материалы</h3><table><tr><th>Тип</th><th>Вес</th></tr><tr><td>Бетон</td><td>10</td></tr></table></section>\n```';
  const result = exportChatCards(answer);
  assert.match(result, /### Материалы/u);
  assert.match(result, /\| Тип \| Вес \|/u);
  assert.doesNotMatch(result, /<section/u);
});
