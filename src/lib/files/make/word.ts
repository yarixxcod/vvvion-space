import { strToU8, zipSync, type Zippable } from "fflate";
import { plain, type Block, type Run, type Slide } from "./blocks.ts";
import { xml } from "./bytes.ts";
import { fit, type Picture } from "./picture.ts";
import { core } from "./pptx.ts";
import { columnWidths } from "./scene.ts";
import type { Theme } from "./theme.ts";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
const FONT = "Calibri";
const tw = (points: number) => Math.round(points * 20);

export type WordInput = { title: string; subtitle: string; author: string; theme: Theme; pictures: Map<string, Picture>; now: Date } & ({ blocks: Block[]; slides?: undefined } | { slides: Slide[]; blocks?: undefined });

/** Real styles, lists and tables, so the file can be edited in Word like any other. */
export function word(input: WordInput): Uint8Array {
  const { theme } = input, wide = input.slides !== undefined;
  const page = wide ? { w: 841.9, h: 595.3 } : { w: 595.3, h: 841.9 }, side = wide ? 60 : 62, width = page.w - side * 2;
  const files: Zippable = {};
  const put = (name: string, body: string) => { files[name] = strToU8(HEAD + body); };
  const rels: string[] = [];
  const relate = (type: string, target: string, outside = false) => { const id = `rId${rels.length + 1}`; rels.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${xml(target)}"${outside ? ' TargetMode="External"' : ""}/>`); return id; };
  relate("styles", "styles.xml"); relate("numbering", "numbering.xml"); relate("settings", "settings.xml");
  const footer = relate("footer", "footer1.xml");
  const media = new Map<Picture, string>();
  let drawing = 0, lists = 0;
  const run = (item: Run, extra = "") => {
    const props = `<w:rPr>${item.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ""}${item.b ? "<w:b/>" : ""}${item.i ? "<w:i/>" : ""}${item.link ? `<w:color w:val="${theme.accent}"/><w:u w:val="single"/>` : extra}</w:rPr>`;
    const text = `<w:r>${props}${item.text.split("\n").map((part) => `<w:t xml:space="preserve">${xml(part)}</w:t>`).join("<w:br/>")}</w:r>`;
    return item.link ? `<w:hyperlink r:id="${relate("hyperlink", item.link, true)}">${text}</w:hyperlink>` : text;
  };
  const para = (runs: Run[], style = "", props = "", extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${props}</w:pPr>${runs.map((item) => run(item, extra)).join("")}</w:p>`;
  const image = (picture: Picture, alt: string, maxW: number, maxH: number) => {
    let name = media.get(picture);
    if (!name) { name = `image${media.size + 1}.${picture.ext}`; media.set(picture, name); files[`word/media/${name}`] = [picture.bytes, { level: 0 }]; }
    const box = fit(picture, Math.min(maxW, picture.width), maxH), size = `cx="${Math.round(box.w * 12_700)}" cy="${Math.round(box.h * 12_700)}"`;
    drawing += 1;
    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${drawing}" name="Картинка ${drawing}" descr="${xml(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${drawing}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relate("image", `media/${name}`)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };
  const table = (block: Extract<Block, { t: "table" }>) => {
    const cols = columnWidths(block, width, wide ? 13 : 10.5);
    const edge = (name: string, on: boolean) => `<w:${name} w:val="${on ? "single" : "nil"}"${on ? ` w:sz="4" w:space="0" w:color="${theme.line}"` : ""}/>`;
    const row = (cells: Run[][], head: boolean) => `<w:tr><w:trPr><w:cantSplit/>${head ? "<w:tblHeader/>" : ""}</w:trPr>${cells.map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${tw(cols[i]!)}" w:type="dxa"/>${head ? `<w:shd w:val="clear" w:color="auto" w:fill="${theme.soft}"/>` : ""}</w:tcPr>${para(head ? cell.map((item) => ({ ...item, b: true })) : cell, "TableText", block.align[i] === "l" ? "" : `<w:jc w:val="${block.align[i] === "r" ? "right" : "center"}"/>`)}</w:tc>`).join("")}</w:tr>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${tw(width)}" w:type="dxa"/><w:tblBorders>${edge("top", false)}${edge("left", false)}${edge("bottom", true)}${edge("right", false)}${edge("insideH", true)}${edge("insideV", false)}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${cols.map((col) => `<w:gridCol w:w="${tw(col)}"/>`).join("")}</w:tblGrid>${row(block.head, true)}${block.rows.map((cells) => row(cells, false)).join("")}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`;
  };
  const chart = (block: Extract<Block, { t: "chart" }>) => {
    const max = Math.max(...block.bars.map((bar) => Math.abs(bar.value))) || 1, label = width * 0.3, value = width * 0.18, room = width - label - value;
    const none = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
    // Bars are rows of block characters scaled to the largest value: they survive any Word version and stay editable.
    const unit = wide ? 26 : 22;
    return `${block.title ? para([{ text: block.title, b: true }], "", "<w:keepNext/>") : ""}<w:tbl><w:tblPr><w:tblW w:w="${tw(width)}" w:type="dxa"/>${none}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${tw(label)}"/><w:gridCol w:w="${tw(room)}"/><w:gridCol w:w="${tw(value)}"/></w:tblGrid>${block.bars.map((bar) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${[[label, para([{ text: bar.label }], "TableText")], [room, para([{ text: "█".repeat(Math.max(1, Math.round((Math.abs(bar.value) / max) * unit))) }], "TableText", "", `<w:color w:val="${theme.accent}"/>`)], [value, para([{ text: bar.text, b: true }], "TableText")]].map(([w, body]) => `<w:tc><w:tcPr><w:tcW w:w="${tw(w as number)}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${body}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`;
  };
  const starts: number[] = [];
  const flow = (blocks: Block[], maxH: number): string => blocks.map((block) => {
    if (block.t === "heading") return para(block.runs, wide ? "Heading2" : `Heading${Math.min(3, Math.max(1, block.level))}`);
    if (block.t === "text") return para(block.runs);
    if (block.t === "quote") return para(block.runs, "Quote");
    if (block.t === "code") return block.text.split("\n").map((line) => para([{ text: line || " ", code: true }], "Code")).join("");
    if (block.t === "table") return table(block);
    if (block.t === "chart") return chart(block);
    if (block.t === "image") { const picture = input.pictures.get(block.src); return picture ? image(picture, block.alt, width, maxH) : ""; }
    if (block.t === "list") {
      let number = 1;
      if (block.ordered) { lists += 1; number = lists + 1; starts.push(Number.parseInt(block.items[0]!.mark, 10) || 1); }
      return block.items.map((item) => para(item.runs, "ListParagraph", `<w:numPr><w:ilvl w:val="${item.level}"/><w:numId w:val="${item.mark === "•" ? 1 : number}"/></w:numPr>`)).join("");
    }
    return "";
  }).join("");

  const under = [input.subtitle, input.author].filter(Boolean);
  let body = "";
  if (input.slides) {
    body += para([{ text: input.title }], "Title", `<w:spacing w:before="${tw(input.slides[0]?.title.length ? 150 : 20)}" w:after="200"/>`) + under.map((line) => para([{ text: line }], "Subtitle")).join("");
    for (const [index, slide] of input.slides.entries()) {
      const images = slide.body.filter((block) => block.t === "image").length, words = slide.body.length - images;
      body += slide.title.length ? para(slide.title, "Heading1", "<w:pageBreakBefore/>") : index ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : "";
      body += flow(slide.body, words ? (plain(slide.body.flatMap((block) => ("runs" in block ? block.runs : block.t === "list" ? block.items.flatMap((item) => item.runs) : []))).length > 350 ? 170 : 240) / Math.max(1, images) : (index || slide.title.length ? 380 : 270) / Math.max(1, images));
    }
  } else {
    body += para([{ text: input.title }], "Title") + under.map((line) => para([{ text: line }], "Subtitle")).join("") + flow(input.blocks, 330);
  }
  put("word/document.xml", `<w:document ${NS}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="${footer}"/><w:pgSz w:w="${tw(page.w)}" w:h="${tw(page.h)}"${wide ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${tw(56)}" w:right="${tw(side)}" w:bottom="${tw(56)}" w:left="${tw(side)}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  put("word/footer1.xml", `<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="${theme.muted}"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="${theme.muted}"/><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:color w:val="${theme.muted}"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:color w:val="${theme.muted}"/><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`);
  const level = (n: number, ordered: boolean, start = 1) => `<w:lvl w:ilvl="${n}"><w:start w:val="${n ? 1 : start}"/><w:numFmt w:val="${ordered ? "decimal" : "bullet"}"/><w:lvlText w:val="${ordered ? `%${n + 1}.` : ["•", "–", "•"][n]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(n + 1) * 420}" w:hanging="360"/></w:pPr><w:rPr>${ordered ? "" : `<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}"/>`}<w:color w:val="${theme.accent}"/></w:rPr></w:lvl>`;
  const abstract = (id: number, ordered: boolean, start = 1) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1, 2].map((n) => level(n, ordered, start)).join("")}</w:abstractNum>`;
  put("word/numbering.xml", `<w:numbering ${NS}>${abstract(0, false)}${starts.map((start, i) => abstract(i + 1, true, start)).join("")}${Array.from({ length: starts.length + 1 }, (_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join("")}</w:numbering>`);
  const size = wide ? 32 : 22;
  const style = (id: string, name: string, ppr: string, rpr: string, based = "Normal", next = "Normal") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${based}"/><w:next w:val="${next}"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const heading = (n: number, points: number, before: number) => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${wide ? 200 : 100}" w:line="264" w:lineRule="auto"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:color w:val="${theme.ink}"/><w:sz w:val="${points * 2}"/><w:szCs w:val="${points * 2}"/>`);
  put("word/styles.xml", `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:color w:val="${theme.ink}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="${wide ? 180 : 140}" w:line="${wide ? 276 : 288}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1, wide ? 28 : 19, wide ? 0 : 360)}${heading(2, wide ? 19 : 15, 280)}${heading(3, wide ? 17 : 12.5, 220)}${style("Title", "Title", `<w:spacing w:after="80" w:line="252" w:lineRule="auto"/>`, `<w:b/><w:color w:val="${wide ? theme.accent : theme.ink}"/><w:sz w:val="${wide ? 80 : 52}"/><w:szCs w:val="${wide ? 80 : 52}"/>`)}${style("Subtitle", "Subtitle", `<w:spacing w:after="160"/>`, `<w:color w:val="${theme.muted}"/><w:sz w:val="${wide ? 36 : 24}"/>`)}${style("ListParagraph", "List Paragraph", `<w:spacing w:after="${wide ? 120 : 70}"/>`, "", "Normal", "ListParagraph")}${style("Quote", "Quote", `<w:shd w:val="clear" w:color="auto" w:fill="${theme.soft}"/><w:spacing w:before="120" w:after="160"/><w:ind w:left="240" w:right="240"/>`, "<w:i/>")}${style("Code", "Code", `<w:shd w:val="clear" w:color="auto" w:fill="${theme.soft}"/><w:spacing w:after="0" w:line="252" w:lineRule="auto"/>`, '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="18"/>', "Normal", "Code")}${style("TableText", "Table Text", '<w:spacing w:after="0" w:line="264" w:lineRule="auto"/>', `<w:sz w:val="${wide ? 26 : 21}"/>`, "Normal", "TableText")}</w:styles>`);
  put("word/settings.xml", `<w:settings ${NS}><w:defaultTabStop w:val="708"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  put("word/_rels/document.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`);
  put("docProps/core.xml", core(input));
  put("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  const kind = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  put("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${kind}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${kind}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${kind}.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="${kind}.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="${kind}.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  return zipSync(files, { level: 6 });
}
