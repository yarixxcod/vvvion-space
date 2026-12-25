import { plain, type Block } from "./blocks.ts";
import { deflate } from "./bytes.ts";
import { font, widthOf, type Face } from "./font.ts";
import { fit, pdfPicture, type Picture } from "./picture.ts";
import { columnWidths, drawBars, tableRows, type Scene, type Shape, H, W } from "./scene.ts";
import { baseline, heightOf, indentOf, leadOf, wrap, type Line, type Para } from "./text.ts";
import type { Theme } from "./theme.ts";

const n = (value: number) => (Math.round(value * 100) / 100).toString();
const rgb = (hex: string) => [0, 2, 4].map((at) => n(parseInt(hex.slice(at, at + 2), 16) / 255)).join(" ");
const utf16 = (text: string) => `<feff${[...text].map((char) => { const code = char.codePointAt(0)!; return code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)].map((unit) => unit.toString(16).padStart(4, "0")).join("") : code.toString(16).padStart(4, "0"); }).join("")}>`;
const NAME: Record<Face, string> = { regular: "F1", bold: "F2", mono: "F3" };

class Page {
  ops: string[] = [];
  links: { box: number[]; url: string }[] = [];
  images = new Set<number>();
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number) { this.w = w; this.h = h; }
}

export class Pdf {
  pages: Page[] = [];
  marks: { title: string; page: number; y: number; level: number }[] = [];
  private pictures: Picture[] = [];
  private used = new Map<Face, Map<number, number>>();
  page!: Page;

  add(w: number, h: number, bg?: string) {
    this.page = new Page(w, h);
    this.pages.push(this.page);
    if (bg && bg !== "FFFFFF") this.rect(0, 0, w, h, bg);
  }
  rect(x: number, y: number, w: number, h: number, fill: string) { this.page.ops.push(`${rgb(fill)} rg ${n(x)} ${n(this.page.h - y - h)} ${n(w)} ${n(h)} re f`); }
  line(x1: number, y: number, x2: number, color: string, width = 0.75) { this.page.ops.push(`${rgb(color)} RG ${n(width)} w ${n(x1)} ${n(this.page.h - y)} m ${n(x2)} ${n(this.page.h - y)} l S`); }
  image(picture: Picture, x: number, y: number, w: number, h: number) {
    let index = this.pictures.indexOf(picture);
    if (index < 0) index = this.pictures.push(picture) - 1;
    this.page.images.add(index);
    this.page.ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.page.h - y - h)} cm /I${index} Do Q`);
  }
  glyphs(text: string, face: Face): string {
    const { glyphs } = font(face);
    let map = this.used.get(face);
    if (!map) this.used.set(face, map = new Map());
    let hex = "";
    for (const char of text) { const code = char.codePointAt(0)!, id = glyphs.get(code) ?? 0; map.set(id, code); hex += id.toString(16).padStart(4, "0"); }
    return hex;
  }
  run(text: string, face: Face, size: number, x: number, y: number, color: string, skew = false) {
    if (text) this.page.ops.push(`BT ${rgb(color)} rg /${NAME[face]} ${n(size)} Tf 1 0 ${skew ? "0.2" : "0"} 1 ${n(x)} ${n(this.page.h - y)} Tm <${this.glyphs(text, face)}> Tj ET`);
  }
  drawLine(para: Para, line: Line, first: boolean, x: number, y: number, width: number, theme: { ink: string; accent: string }) {
    const indent = indentOf(para), base = y + baseline(para), color = para.color ?? theme.ink;
    if (first && para.mark) this.run(para.mark, para.mark.length > 1 ? "bold" : "regular", para.size, x + (para.indent ?? 0), base, para.markColor ?? color);
    const shift = para.align === "r" ? width - indent - line.w : para.align === "c" ? (width - indent - line.w) / 2 : 0;
    for (const seg of line.segs) {
      const at = x + indent + shift + seg.x;
      this.run(seg.text, seg.face, para.size, at, base, seg.link ? theme.accent : color, seg.skew);
      if (seg.link && /^https?:\/\/[\x21-\x7e]+$/i.test(encodeURI(decodeURI2(seg.link)))) this.page.links.push({ url: encodeURI(decodeURI2(seg.link)), box: [at, this.page.h - y - leadOf(para), at + seg.w, this.page.h - y] });
    }
  }
  paras(list: Para[], x: number, y: number, w: number, theme: { ink: string; accent: string }) {
    for (const para of list) {
      wrap(para, w).forEach((line, i) => { this.drawLine(para, line, i === 0, x, y, w, theme); y += leadOf(para); });
      y += para.after ?? 0;
    }
    return y;
  }
  shape(shape: Shape, theme: { ink: string; accent: string }) {
    if (shape.t === "rect") this.rect(shape.x, shape.y, shape.w, shape.h, shape.fill);
    else if (shape.t === "image") this.image(shape.picture, shape.x, shape.y, shape.w, shape.h);
    else if (shape.t === "text") {
      const spare = shape.valign && shape.valign !== "top" ? shape.h - heightOf(shape.paras, shape.w) : 0;
      this.paras(shape.paras, shape.x, shape.y + (shape.valign === "middle" ? spare / 2 : spare), shape.w, theme);
    } else {
      let y = shape.y;
      shape.rows.forEach((row, r) => { this.row(row, r === 0, shape.x, y, shape.w, shape.cols, shape.pad, shape.headFill, shape.line, theme); y += row.h; });
    }
  }
  row(row: { h: number; cells: Para[] }, head: boolean, x: number, y: number, w: number, cols: number[], pad: number, fill: string, line: string, theme: { ink: string; accent: string }) {
    if (head) this.rect(x, y, w, row.h, fill);
    let at = x;
    row.cells.forEach((cell, i) => { this.paras([cell], at + 10, y + pad, cols[i]! - 20, theme); at += cols[i]!; });
    this.line(x, y + row.h, x + w, line);
  }

  bytes(info: { title: string; author: string; now: Date }): Uint8Array {
    const parts: Uint8Array[] = [], offsets: number[] = [];
    let size = 0;
    const text = (value: string) => new Uint8Array(Buffer.from(value, "latin1"));
    const push = (data: Uint8Array) => { parts.push(data); size += data.length; };
    let next = 1;
    const id = () => next++;
    const object = (number: number, body: string, stream?: Uint8Array) => {
      offsets[number] = size;
      push(text(`${number} 0 obj\n${stream ? body.replace(/>>\s*$/, `/Length ${stream.length} >>`) : body}\n`));
      if (stream) { push(text("stream\n")); push(stream); push(text("\nendstream\n")); }
      push(text("endobj\n"));
    };
    push(text("%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n"));
    const catalog = id(), tree = id(), about = id();
    const fonts: string[] = [];
    for (const [face, map] of this.used) {
      const { data, upm, ascent, descent, box, widths } = font(face);
      const root = id(), child = id(), describe = id(), file = id(), unicode = id();
      const name = { regular: "DocSans", bold: "DocSans-Bold", mono: "DocMono" }[face], unit = (value: number) => Math.round((value * 1000) / upm);
      const ids = [...map.keys()].sort((a, b) => a - b);
      object(root, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${child} 0 R] /ToUnicode ${unicode} 0 R >>`);
      object(child, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${describe} 0 R /DW 600 /W [${ids.map((glyph) => `${glyph} [${unit(widths[glyph]!)}]`).join(" ")}] /CIDToGIDMap /Identity >>`);
      object(describe, `<< /Type /FontDescriptor /FontName /${name} /Flags ${face === "mono" ? 5 : 4} /FontBBox [${box.map(unit).join(" ")}] /ItalicAngle 0 /Ascent ${unit(ascent)} /Descent ${unit(descent)} /CapHeight 727 /StemV ${face === "bold" ? 140 : 80} /FontFile2 ${file} 0 R >>`);
      object(file, `<< /Filter /FlateDecode /Length1 ${data.length} >>`, deflate(data));
      const lines = ids.filter(Boolean).map((glyph) => `<${glyph.toString(16).padStart(4, "0")}> <${map.get(glyph)!.toString(16).padStart(4, "0")}>`);
      const chunks = Array.from({ length: Math.ceil(lines.length / 100) }, (_, i) => lines.slice(i * 100, i * 100 + 100));
      object(unicode, "<< /Filter /FlateDecode >>", deflate(text(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${chunks.map((chunk) => `${chunk.length} beginbfchar\n${chunk.join("\n")}\nendbfchar`).join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`)));
      fonts.push(`/${NAME[face]} ${root} 0 R`);
    }
    const images = this.pictures.map((picture) => {
      const made = pdfPicture(picture), number = id(), mask = made.mask ? id() : 0;
      object(number, `<< ${made.dict}${mask ? ` /SMask ${mask} 0 R` : ""} >>`, made.data);
      if (made.mask) object(mask, `<< ${made.mask.dict} >>`, made.mask.data);
      return number;
    });
    const pages = this.pages.map(() => id());
    this.pages.forEach((page, i) => {
      const content = id(), notes = page.links.map((link) => { const number = id(); object(number, `<< /Type /Annot /Subtype /Link /Rect [${link.box.map(n).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${link.url.replace(/[\\()]/g, "\\$&")}) >> >>`); return number; });
      object(content, "<< /Filter /FlateDecode >>", deflate(text(page.ops.join("\n"))));
      object(pages[i]!, `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(page.w)} ${n(page.h)}] /Resources << /Font << ${fonts.join(" ")} >>${page.images.size ? ` /XObject << ${[...page.images].map((image) => `/I${image} ${images[image]} 0 R`).join(" ")} >>` : ""} >> /Contents ${content} 0 R${notes.length ? ` /Annots [${notes.map((note) => `${note} 0 R`).join(" ")}]` : ""} >>`);
    });
    object(tree, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((page) => `${page} 0 R`).join(" ")}] >>`);
    let outline = 0;
    if (this.marks.length > 1) {
      outline = id();
      const ids = this.marks.map(() => id());
      this.marks.forEach((mark, i) => object(ids[i]!, `<< /Title ${utf16(mark.title.slice(0, 160))} /Parent ${outline} 0 R /Dest [${pages[mark.page]} 0 R /XYZ 0 ${n(this.pages[mark.page]!.h - mark.y)} 0]${i ? ` /Prev ${ids[i - 1]} 0 R` : ""}${i < ids.length - 1 ? ` /Next ${ids[i + 1]} 0 R` : ""} >>`));
      object(outline, `<< /Type /Outlines /First ${ids[0]} 0 R /Last ${ids.at(-1)} 0 R /Count ${ids.length} >>`);
    }
    object(about, `<< /Title ${utf16(info.title)}${info.author ? ` /Author ${utf16(info.author)}` : ""} /Producer (VVVion Space) /CreationDate (D:${info.now.toISOString().replace(/\D/g, "").slice(0, 14)}Z) >>`);
    object(catalog, `<< /Type /Catalog /Pages ${tree} 0 R${outline ? ` /Outlines ${outline} 0 R` : ""} /ViewerPreferences << /DisplayDocTitle true >> >>`);
    const start = size;
    push(text(`xref\n0 ${next}\n0000000000 65535 f \n${Array.from({ length: next - 1 }, (_, i) => `${String(offsets[i + 1]).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${next} /Root ${catalog} 0 R /Info ${about} 0 R >>\nstartxref\n${start}\n%%EOF\n`));
    return new Uint8Array(Buffer.concat(parts));
  }
}
function decodeURI2(value: string) { try { return decodeURI(value); } catch { return value; } }

export function slidesPdf(list: Scene[], theme: Theme): Pdf {
  const pdf = new Pdf();
  for (const scene of list) {
    pdf.add(W, H, scene.bg);
    for (const shape of scene.shapes) pdf.shape(shape, theme);
    if (pdf.marks.at(-1)?.title !== scene.title) pdf.marks.push({ title: scene.title, page: pdf.pages.length - 1, y: 0, level: 1 });
  }
  return pdf;
}

const A4 = { w: 595.28, h: 841.89 }, LEFT = 62, TOP = 60, BOTTOM = 62;

/** A4 pages of running text. */
export function pagesPdf(input: { title: string; subtitle: string; author: string; blocks: Block[]; theme: Theme; pictures: Map<string, Picture> }): Pdf {
  const pdf = new Pdf(), { theme } = input, width = A4.w - LEFT * 2, floor = A4.h - BOTTOM;
  let y = TOP;
  const turn = () => { pdf.add(A4.w, A4.h); y = TOP; };
  turn();
  const room = (need: number) => { if (y + need > floor && y > TOP) turn(); };
  const write = (para: Para, x = LEFT, w = width, keep = 0) => {
    const lines = wrap(para, w), step = leadOf(para);
    room(step * Math.min(lines.length, 2) + keep);
    lines.forEach((line, i) => {
      // Never leave the last line of a paragraph alone on a page.
      if (y + step > floor || (i === lines.length - 2 && lines.length > 3 && y + step * 2 > floor)) turn();
      pdf.drawLine(para, line, i === 0, x, y, w, theme);
      y += step;
    });
    y += para.after ?? 0;
  };
  write({ runs: [{ text: input.title, b: true }], size: input.title.length > 60 ? 23 : 27, lead: 1.2, after: 8 });
  const under = [input.subtitle, input.author].filter(Boolean).join("\n");
  if (under) write({ runs: [{ text: under }], size: 12, color: theme.muted, lead: 1.45 });
  y += 18;
  input.blocks.forEach((block, index) => {
    if (block.t === "heading") {
      const level = Math.min(3, Math.max(1, block.level)), size = [19, 15.5, 12.5][level - 1]!;
      if (y > TOP) y += size * 0.75;
      room(size * 1.25 + 60);
      pdf.marks.push({ title: plain(block.runs), page: pdf.pages.length - 1, y, level });
      write({ runs: block.runs.map((run) => ({ ...run, b: true })), size, lead: 1.25, after: size * 0.4 });
    } else if (block.t === "text") write({ runs: block.runs, size: 11, lead: 1.5, after: 8, }, LEFT, width, input.blocks[index + 1]?.t === "list" ? 16 : 0);
    else if (block.t === "list") {
      for (const item of block.items) write({ runs: item.runs, size: 11, lead: 1.45, after: 4, mark: item.mark, markColor: theme.accent, indent: item.level * 16 });
      y += 6;
    } else if (block.t === "quote") {
      const para: Para = { runs: block.runs, size: 11, lead: 1.5 }, h = heightOf([para], width - 32) + 20;
      if (h < 400) { room(h); pdf.rect(LEFT, y, width, h, theme.soft); pdf.paras([para], LEFT + 16, y + 10, width - 32, theme); y += h + 12; }
      else write({ ...para, after: 10 }, LEFT + 16, width - 32);
    } else if (block.t === "code") {
      const lines = block.text.split("\n").flatMap((line) => wrap({ runs: [{ text: line.replace(/ /g, "\u00a0") || "\u00a0", code: true }], size: 9 }, width - 24));
      const para: Para = { runs: [], size: 9, lead: 1.4 }, step = leadOf(para);
      let first = true;
      for (const line of lines) {
        if (y + step + 10 > floor) { pdf.rect(LEFT, y, width, 8, theme.soft); turn(); first = true; }
        if (first) { pdf.rect(LEFT, y, width, 8, theme.soft); y += 8; first = false; }
        pdf.rect(LEFT, y - 0.3, width, step + 0.6, theme.soft);
        pdf.drawLine(para, line, false, LEFT + 12, y, width - 24, theme);
        y += step;
      }
      pdf.rect(LEFT, y - 0.3, width, 8, theme.soft);
      y += 20;
    } else if (block.t === "table") {
      const size = block.head.length > 5 ? 8.5 : block.head.length > 3 ? 9.5 : 10, pad = 6, cols = columnWidths(block, width, size), rows = tableRows(block, cols, size, theme, pad);
      room(rows[0]!.h + (rows[1]?.h ?? 0));
      rows.forEach((row, i) => {
        if (i && y + row.h > floor) { turn(); pdf.row(rows[0]!, true, LEFT, y, width, cols, pad, theme.soft, theme.line, theme); y += rows[0]!.h; }
        pdf.row(row, i === 0, LEFT, y, width, cols, pad, theme.soft, theme.line, theme);
        y += row.h;
      });
      y += 16;
    } else if (block.t === "image") {
      const picture = input.pictures.get(block.src);
      if (!picture) return;
      const box = fit(picture, Math.min(width, picture.width), 330);
      room(box.h + 24);
      pdf.image(picture, LEFT + (width - box.w) / 2, y, box.w, box.h);
      y += box.h + 8;
      if (block.alt && !/^(?:картинка|image|изображение|сурет)$/i.test(block.alt)) write({ runs: [{ text: block.alt }], size: 9, color: theme.muted, align: "c" });
      y += 10;
    } else if (block.t === "chart") {
      const need = block.bars.length * 24 + (block.title ? 26 : 0);
      room(need + 8);
      const made = drawBars(block, { x: LEFT, y, w: width, h: need }, theme);
      for (const shape of made.shapes) pdf.shape(shape, theme);
      y += made.used + 16;
    }
  });
  pdf.pages.forEach((page, i) => {
    pdf.page = page;
    const label = `${i + 1} / ${pdf.pages.length}`;
    if (pdf.pages.length > 1) pdf.run(label, "regular", 9, A4.w - LEFT - widthOf(label, "regular", 9), A4.h - 32, theme.muted);
  });
  return pdf;
}
