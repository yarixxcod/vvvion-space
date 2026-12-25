import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync, crc32 } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import { documentText } from "../document-text.ts";
import { makeDocument, pictureSources, type Format } from "./index.ts";
import { inline, parseBlocks, plain, toSlides } from "./blocks.ts";

/** A tiny real PNG with transparency. */
function png(width: number, height: number): Uint8Array {
  const chunk = (name: string, body: Buffer) => { const head = Buffer.concat([Buffer.from(name, "latin1"), body]), out = Buffer.alloc(body.length + 12); out.writeUInt32BE(body.length, 0); head.copy(out, 4); out.writeUInt32BE(crc32(head), body.length + 8); return out; };
  const size = Buffer.alloc(13); size.writeUInt32BE(width, 0); size.writeUInt32BE(height, 4); size[8] = 8; size[9] = 6;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", size), chunk("IDAT", deflateSync(Buffer.alloc((width * 4 + 1) * height, 1))), chunk("IEND", Buffer.alloc(0))]));
}
const rows = (n: number) => Array.from({ length: n }, (_, i) => `- Пункт ${i + 1}: довольно длинное описание, которое занимает на слайде больше одной строки и проверяет перенос на следующий слайд`).join("\n");
const CONTENT = `## Қысқаша
Ұсыныс: алдымен **сынақ** сабағы ([сайт](https://a.kz/)). Таңдау: ә, ғ, қ, ң, ө, ұ, ү, һ, і.

## Цены & условия <2026>
| Зал | Месяц |
|---|---:|
| Invictus | 35 000 ₸ |
| Hero's | 25 000 ₸ |

![Схема](/api/disk/picture-1)

## Загрузка
\`\`\`chart
Людей в зале
7:00: 35 %
18:00: 92 %
\`\`\`

## Шаги
${rows(24)}`;
const make = (format: Format, kind: "presentation" | "document", content = CONTENT) =>
  makeDocument({ format, kind, title: "Спортзалы", subtitle: "Обзор 💪", content, images: new Map([["/api/disk/picture-1", png(40, 30)]]) });

test("every format opens again with all its words", () => {
  for (const kind of ["presentation", "document"] as const) for (const format of ["pdf", "docx", "pptx"] as const) {
    const made = make(format, kind), { text, problem } = documentText(`a.${format}`, made.bytes);
    const flat = text.replace(/\s+/g, " ");
    assert.equal(problem, undefined, `${kind} ${format}`);
    for (const part of ["Спортзалы", "Қысқаша", "ә, ғ, қ, ң, ө, ұ, ү, һ, і", "Цены & условия <2026>", "35 000 ₸", "Людей в зале", "92 %", "Пункт 1:", "Пункт 24:"]) assert.ok(flat.includes(part), `${kind} ${format}: ${part}`);
    assert.deepEqual(made.warnings, []);
  }
});

test("the parts of Word and PowerPoint files are complete", () => {
  const deck = unzipSync(make("pptx", "presentation").bytes), names = Object.keys(deck);
  const types = strFromU8(deck["[Content_Types].xml"]!);
  for (const name of names.filter((item) => /slides\/slide\d+\.xml$/.test(item))) assert.ok(types.includes(`/${name}`), name);
  for (const [zip, folder] of [[deck, "ppt/slides/"], [unzipSync(make("docx", "document").bytes), "word/"]] as const)
    for (const name of Object.keys(zip).filter((item) => item.startsWith(`${folder}_rels/`))) {
      const rels = strFromU8(zip[name]!), body = strFromU8(zip[name.replace("_rels/", "").replace(".rels", "")]!);
      for (const [, target] of rels.matchAll(/Target="([^"]+)"(?! TargetMode)/g)) assert.ok(zip[new URL(target!, `http://x/${folder}`).pathname.slice(1)], `${name}: ${target}`);
      for (const [, id] of body.matchAll(/r:(?:id|embed)="([^"]+)"/g)) assert.ok(rels.includes(`Id="${id}"`), `${name}: ${id}`);
    }
});

test("PDF offsets are exact and long lists continue on new slides", () => {
  const { bytes, pages } = make("pdf", "presentation"), raw = Buffer.from(bytes).toString("latin1");
  const start = Number(/startxref\n(\d+)/.exec(raw)![1]);
  assert.ok(raw.startsWith("xref", start));
  [...raw.slice(start).matchAll(/^(\d{10}) 00000 n /gm)].forEach((match, i) => assert.ok(raw.startsWith(`${i + 1} 0 obj`, Number(match[1])), `object ${i + 1}`));
  assert.ok(pages! > 6);
  assert.ok(raw.includes("/SMask"));
});

test("a missing picture is reported, not hidden, and an unknown script is refused", () => {
  const made = makeDocument({ format: "pdf", kind: "document", title: "A", content: "Текст\n\n![x](https://example.com/a.png)" });
  assert.equal(made.warnings.length, 1);
  assert.deepEqual(pictureSources("![x](/api/disk/abc) и ![y](/api/disk/def)"), ["/api/disk/abc", "/api/disk/def"]);
  assert.throws(() => makeDocument({ format: "pdf", kind: "document", title: "A", content: "这是一个中文文档的内容" }), /шрифт/);
  assert.ok(makeDocument({ format: "docx", kind: "document", title: "A", content: "这是一个中文文档的内容" }).bytes.length > 1_000);
  assert.throws(() => makeDocument({ format: "pdf", kind: "document", title: "A", content: "# A" }), /содержания/);
});

test("Markdown of models becomes slides", () => {
  assert.equal(plain(inline("**Итог:** 5*3 и snake_case_name, `a*b`")), "Итог: 5*3 и snake_case_name, a*b");
  const slides = toSlides(parseBlocks("# Обзор\n## Один\n- a\n  - b\n\n---\n## Два\nтекст\n# Часть\n## Три\n1. x\n2. y"), "Обзор");
  assert.deepEqual(slides.map((slide) => [plain(slide.title), slide.section === true]), [["Обзор", true], ["Один", false], ["Два", false], ["Часть", true], ["Три", false]]);
  for (const text of ["|a|b|\n|-|-|", "```", "- ", "> ", "![", "| a |\n|--|", "#".repeat(500), "*".repeat(3_000), "[".repeat(3_000), "**a".repeat(2_000)]) assert.ok(Array.isArray(parseBlocks(text)));
});

test("tables become a workbook with numbers, formats and formulas", () => {
  const content = "## Тарифы\n\n| Сервис | Цена | Скидка | Телефон |\n|---|---|---|---|\n| Naga | 1 200,50 ₽ | 15 % | 0701 |\n| Navy | $9 | 5% | +7 708 513 |\n| Итого | =SUM(B2:B3) | =WEBSERVICE(\"http://x\") |  |\n\n## Тарифы\n\n| A | B |\n|---|---|\n| 1 | 2 |";
  const made = makeDocument({ format: "xlsx", kind: "document", title: "Цены", content });
  const files = unzipSync(made.bytes), read = (name: string) => strFromU8(files[name]!);
  const first = read("xl/worksheets/sheet1.xml");
  assert.match(read("xl/workbook.xml"), /name="Тарифы"[\s\S]*name="Тарифы 2"/);
  assert.match(first, /<v>1200\.5<\/v>/);
  assert.match(first, /<v>0\.15<\/v>/);
  assert.match(first, /<f>SUM\(B2:B3\)<\/f>/);
  assert.ok(!/<f>[^<]*WEBSERVICE/.test(first) && first.includes("0701"), "outside calls and codes stay text");
  assert.match(first, /<autoFilter ref="A1:D4"\/>/);
  assert.throws(() => makeDocument({ format: "xlsx", kind: "document", title: "Нет", content: "Просто текст" }), /таблица/);
});

test("broken and hostile files end with a reason", () => {
  for (const bytes of [new Uint8Array(0), new TextEncoder().encode("%PDF-1.4\n1 0 obj << /Type /Page /Parent 1 0 R /Kids [1 0 R] >> endobj trailer << /Root 1 0 R >>"), make("pdf", "document").bytes.slice(0, 5_000)]) {
    const read = documentText("a.pdf", bytes);
    assert.ok(read.problem || read.text);
  }
  assert.ok(documentText("a.docx", new Uint8Array([80, 75, 3, 4, 0])).problem);
});
