import { strToU8, zipSync, type Zippable } from "fflate";
import { plain, type Block } from "./blocks.ts";
import { xml } from "./bytes.ts";
import type { Theme } from "./theme.ts";

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export type Cell = { text: string } | { value: number; format: string } | { formula: string; format?: string };
type Row = { kind: "head" | "data" | "note" | "title"; cells: Cell[] };
type Sheet = { name: string; rows: Row[]; tables: { from: number; to: number; cols: number }[] };

const SIGNS: Record<string, string> = { "₽": "₽", "руб": "₽", "руб.": "₽", "р.": "₽", "₸": "₸", "тг": "₸", "тенге": "₸", "$": "$", "usd": "$", "€": "€", "eur": "€", "£": "£" };

/** "1 200,50 ₽" becomes a number with a format, so Excel can count it. Phones, codes and dates stay text. */
export function readCell(source: string): Cell {
  const text = source.trim();
  if (/^=/.test(text)) { const formula = safeFormula(text); return formula ? { formula } : { text }; }
  const match = /^([-−+])?\s*([$€£₽₸])?\s*(\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+)(?:([.,])(\d{1,6}))?\s*(%|[$€£₽₸]|руб\.?|р\.|тг|тенге|usd|eur)?$/iu.exec(text);
  if (!match) return { text };
  const whole = match[3]!.replace(/\D/g, "");
  if ((whole.length > 1 && whole.startsWith("0")) || whole.length > 12) return { text };
  // "1,200" with a comma and three digits is a thousand in English tables and nothing else is likely.
  if (match[4] === "," && match[5]!.length === 3 && whole !== "0") return { value: Number(`${match[1] && match[1] !== "+" ? "-" : ""}${whole}${match[5]}`), format: "#,##0" };
  const value = Number(`${match[1] && match[1] !== "+" ? "-" : ""}${whole}.${match[5] ?? 0}`);
  const digits = match[5] ? `.${"0".repeat(Math.min(4, match[5].length))}` : "";
  if (match[6] === "%") return { value: value / 100, format: `0${digits}%` };
  const sign = SIGNS[(match[2] ?? match[6] ?? "").toLowerCase()];
  const base = whole.length > 3 || sign ? `#,##0${digits}` : `0${digits}`;
  return { value, format: !sign ? (digits ? base : whole.length > 3 && /\D/.test(match[3]!) ? "#,##0" : "General") : match[2] ? `"${sign}"${base}` : `${base}" ${sign}"` };
}

/** Only arithmetic and ordinary functions over cells of the same file: no links, no calls outside. */
export function safeFormula(text: string): string {
  const body = text.slice(1).trim().replace(/;/g, ",");
  if (!body || body.length > 400 || /[[\]{}|@#\\]|https?:|\b(?:WEBSERVICE|HYPERLINK|INDIRECT|CALL|EXEC|REGISTER(?:\.ID)?|IMPORT\w*|RTD|DDE|FILTERXML|IMAGE|SQL\.REQUEST)\b/iu.test(body)) return "";
  return /^[\p{L}\p{N}\s+\-*/^(),.:%<>=&"'!$_?]+$/u.test(body) ? body : "";
}

function sheets(blocks: Block[], title: string): Sheet[] {
  const level = Math.min(...blocks.map((block) => (block.t === "heading" ? block.level : 9)));
  const out: Sheet[] = [];
  const open = (name: string) => { const sheet: Sheet = { name, rows: [], tables: [] }; out.push(sheet); return sheet; };
  let sheet: Sheet | undefined;
  for (const block of blocks) {
    if (block.t === "heading" && block.level === level && (!sheet || sheet.rows.length)) { sheet = open(plain(block.runs)); continue; }
    sheet ??= open(title);
    if (block.t === "heading") sheet.rows.push({ kind: "title", cells: [{ text: plain(block.runs) }] });
    else if (block.t === "table") {
      if (sheet.rows.length) sheet.rows.push({ kind: "note", cells: [] });
      const from = sheet.rows.length;
      sheet.rows.push({ kind: "head", cells: block.head.map((cell) => ({ text: plain(cell) })) });
      for (const row of block.rows) sheet.rows.push({ kind: "data", cells: row.map((cell) => readCell(plain(cell))) });
      // A total looks like the numbers above it.
      for (const row of sheet.rows.slice(from + 1)) row.cells.forEach((cell, col) => {
        if (!("formula" in cell)) return;
        const above = sheet!.rows.slice(from + 1).map((item) => item.cells[col]).find((item) => item && "value" in item);
        if (above && "value" in above) cell.format = above.format;
      });
      sheet.tables.push({ from, to: sheet.rows.length - 1, cols: block.head.length });
    } else if (block.t === "chart") {
      if (sheet.rows.length) sheet.rows.push({ kind: "note", cells: [] });
      const from = sheet.rows.length;
      sheet.rows.push({ kind: "head", cells: [{ text: block.title || "Показатель" }, { text: "Значение" }] });
      for (const bar of block.bars) sheet.rows.push({ kind: "data", cells: [{ text: bar.label }, readCell(bar.text)] });
      sheet.tables.push({ from, to: sheet.rows.length - 1, cols: 2 });
    } else if (block.t === "list") for (const item of block.items) sheet.rows.push({ kind: "note", cells: [{ text: plain(item.runs) }] });
    else if (block.t === "text" || block.t === "quote") sheet.rows.push({ kind: "note", cells: [{ text: plain(block.runs) }] });
  }
  return out.filter((item) => item.rows.length);
}

const column = (index: number): string => (index >= 26 ? column(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
const shown = (cell: Cell) => ("text" in cell ? cell.text : "formula" in cell ? "0000000000" : String(cell.value) + cell.format.replace(/[#0,.]/g, ""));

/** A real workbook: numbers count, headers stay in sight and have filters, formulas are recalculated on opening. */
export function workbook(input: { blocks: Block[]; title: string; author: string; now: Date; theme: Theme }): { bytes: Uint8Array; sheets: number } {
  const list = sheets(input.blocks, input.title);
  if (!list.some((sheet) => sheet.tables.length)) throw new Error("Для Excel в content нужна хотя бы одна таблица Markdown: строка заголовков, строка |---| и строки данных");
  if (list.length > 40) throw new Error("Получилось больше 40 листов, объедини таблицы");
  const files: Zippable = {};
  const put = (name: string, body: string) => { files[name] = strToU8(HEAD + body); };
  const formats: string[] = [];
  const style = (format: string) => { let at = formats.indexOf(format); if (at < 0) at = formats.push(format) - 1; return 5 + at; };
  const used = new Set<string>();
  const names = list.map((sheet) => {
    const base = sheet.name.replace(/[[\]:*?/\\']/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Лист";
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
  list.forEach((sheet, index) => {
    const wide = Math.max(1, ...sheet.rows.map((row) => row.cells.length));
    const widths = Array.from({ length: wide }, (_, col) => Math.min(60, Math.max(9, ...sheet.rows.filter((row) => row.kind === "head" || row.kind === "data").map((row) => Math.max(0, ...(row.cells[col] ? shown(row.cells[col]).split("\n") : [""]).map((line) => line.length)) + 3))));
    const body = sheet.rows.map((row, at) => {
      const cells = row.cells.map((cell, col) => {
        const ref = `${column(col)}${at + 1}`;
        if ("formula" in cell) return `<c r="${ref}" s="${cell.format && cell.format !== "General" ? style(cell.format) : 4}"><f>${xml(cell.formula)}</f></c>`;
        if ("value" in cell) return `<c r="${ref}" s="${cell.format === "General" ? 4 : style(cell.format)}"><v>${cell.value}</v></c>`;
        return cell.text ? `<c r="${ref}" s="${{ head: 1, title: 2, note: 3, data: 4 }[row.kind]}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.text.slice(0, 32_000))}</t></is></c>` : "";
      }).join("");
      return `<row r="${at + 1}">${cells}</row>`;
    }).join("");
    const only = sheet.tables.length === 1 ? sheet.tables[0]! : null;
    const pane = only && only.to - only.from > 1 ? `<pane ySplit="${only.from + 1}" topLeftCell="A${only.from + 2}" activePane="bottomLeft" state="frozen"/>` : "";
    const filter = only && only.to > only.from ? `<autoFilter ref="A${only.from + 1}:${column(only.cols - 1)}${only.to + 1}"/>` : "";
    put(`xl/worksheets/sheet${index + 1}.xml`, `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"${index ? "" : ' tabSelected="1"'}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths.map((width, col) => `<col min="${col + 1}" max="${col + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData>${filter}</worksheet>`);
  });
  const { theme } = input;
  const borders = `<borders count="2"><border/><border><left/><right/><top/><bottom style="thin"><color rgb="FF${theme.line}"/></bottom></border></borders>`;
  put("xl/styles.xml", `<styleSheet xmlns="${MAIN}">${formats.length ? `<numFmts count="${formats.length}">${formats.map((format, at) => `<numFmt numFmtId="${164 + at}" formatCode="${xml(format)}"/>`).join("")}</numFmts>` : ""}<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF${theme.accent}"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${theme.soft}"/></patternFill></fill></fills>${borders}<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${5 + formats.length}"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf fontId="2" applyFont="1"/><xf fontId="3" applyFont="1"/><xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>${formats.map((_, at) => `<xf numFmtId="${164 + at}" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>`).join("")}</cellXfs></styleSheet>`);
  put("xl/workbook.xml", `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((name, at) => `<sheet name="${xml(name)}" sheetId="${at + 1}" r:id="rId${at + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  put("xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, at) => `<Relationship Id="rId${at + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${at + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  put("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  put("docProps/core.xml", `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(input.title)}</dc:title><dc:creator>${xml(input.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${input.now.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`);
  put("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${names.map((_, at) => `<Override PartName="/xl/worksheets/sheet${at + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  return { bytes: zipSync(files, { level: 6 }), sheets: list.length };
}
