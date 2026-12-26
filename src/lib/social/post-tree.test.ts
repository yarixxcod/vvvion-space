import assert from "node:assert/strict";
import test from "node:test";
import { postTree, treeText, type PostNode } from "./post-tree.ts";

test("a post becomes a tree without anything dangerous", () => {
  assert.equal(postTree("Просто текст\nс новой строки"), null);
  const tree = postTree('<div style="background:linear-gradient(90deg,#000,#fff);padding:24px;border-radius:20px;color:#fff"><p>Привет <b>мир</b></p><script>alert(1)</script><a href="javascript:x">нет</a></div>');
  const card = tree![0] as Exclude<PostNode, string>;
  assert.equal(card.t, "div");
  assert.equal(card.s?.r, 20);
  assert.equal(card.s?.p, 24);
  assert.doesNotMatch(JSON.stringify(tree), /script|javascript/);
  assert.match(treeText(tree!), /Привет мир/);
});
test("markdown is a tree as well", () => {
  const tree = JSON.stringify(postTree("## Заголовок\n\n- раз\n- **два**\n\n[сайт](https://example.com)"));
  for (const piece of ['"t":"h2"', '"t":"li"', '"t":"b"', '"href":"https://example.com"']) assert.ok(tree.includes(piece), piece);
});
