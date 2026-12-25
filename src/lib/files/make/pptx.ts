import { strToU8, zipSync, type Zippable } from "fflate";
import type { Run } from "./blocks.ts";
import { xml } from "./bytes.ts";
import type { Picture } from "./picture.ts";
import { H, W, type Scene, type Shape } from "./scene.ts";
import { MARK_GAP, type Para } from "./text.ts";
import type { Theme } from "./theme.ts";

const emu = (value: number) => Math.round(value * 12_700);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const FONT = "Arial";
const fill = (color: string) => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;

export function pptx(list: Scene[], theme: Theme, info: { title: string; author: string; now: Date }): Uint8Array {
  const files: Zippable = {};
  const put = (name: string, body: string) => { files[name] = strToU8(HEAD + body); };
  const media = new Map<Picture, string>();
  for (const scene of list) for (const shape of scene.shapes) if (shape.t === "image" && !media.has(shape.picture)) {
    const name = `image${media.size + 1}.${shape.picture.ext}`;
    media.set(shape.picture, name);
    files[`ppt/media/${name}`] = [shape.picture.bytes, { level: 0 }];
  }
  list.forEach((scene, index) => {
    const rels: string[] = [`<Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`];
    const relate = (type: string, target: string, outside = false) => {
      const id = `rId${rels.length + 1}`;
      rels.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${xml(target)}"${outside ? ' TargetMode="External"' : ""}/>`);
      return id;
    };
    const run = (item: Run, para: Para) => {
      const size = Math.round(para.size * 100 * 0.98), color = item.link ? theme.accent : para.color ?? theme.ink;
      const props = `<a:rPr lang="ru-RU" sz="${size}"${item.b ? ' b="1"' : ' b="0"'}${item.i ? ' i="1"' : ""} dirty="0">${fill(color)}<a:latin typeface="${item.code ? "Courier New" : FONT}"/><a:cs typeface="${item.code ? "Courier New" : FONT}"/>${item.link ? `<a:hlinkClick r:id="${relate("hyperlink", item.link, true)}"/>` : ""}</a:rPr>`;
      return item.text.split("\n").map((part) => `<a:r>${props}<a:t>${xml(part)}</a:t></a:r>`).join(`<a:br>${props.replace(/<a:hlinkClick[^>]*>/, "")}</a:br>`);
    };
    const paragraph = (para: Para, last: boolean) => {
      const hang = para.mark ? emu(para.size * (para.mark.length > 2 ? 1.9 : MARK_GAP)) : 0, left = emu(para.indent ?? 0) + hang;
      const number = para.mark && /^(\d+)\.$/.exec(para.mark);
      const bullet = !para.mark ? "<a:buNone/>" : `<a:buClr><a:srgbClr val="${para.markColor ?? theme.accent}"/></a:buClr>${number ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${number[1] === "1" ? "" : ` startAt="${number[1]}"`}/>` : '<a:buFont typeface="Arial"/><a:buChar char="•"/>'}`;
      return `<a:p><a:pPr marL="${left}" indent="${-hang}" algn="${para.align === "c" ? "ctr" : para.align === "r" ? "r" : "l"}"><a:lnSpc><a:spcPct val="${Math.round(((para.lead ?? 1.35) / 1.17) * 100_000)}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${last ? 0 : Math.round((para.after ?? 0) * 100)}"/></a:spcAft>${bullet}</a:pPr>${para.runs.map((item) => run(item, para)).join("")}</a:p>`;
    };
    const body = (list2: Para[]) => list2.map((para, i) => paragraph(para, i === list2.length - 1)).join("") || "<a:p/>";
    const frame = (shape: { x: number; y: number; w: number; h: number }, tag = "a") => `<${tag}:xfrm><a:off x="${emu(shape.x)}" y="${emu(shape.y)}"/><a:ext cx="${emu(shape.w)}" cy="${emu(shape.h)}"/></${tag}:xfrm>`;
    const draw = (shape: Shape, id: number): string => {
      if (shape.t === "rect") return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Блок ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${frame(shape)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill(shape.fill)}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ru-RU"/></a:p></p:txBody></p:sp>`;
      if (shape.t === "image") return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Картинка ${id}" descr="${xml(shape.alt)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${relate("image", `../media/${media.get(shape.picture)}`)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${frame(shape)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
      if (shape.t === "table") {
        const edge = (name: string, color: string | null) => `<a:${name}${color ? ' w="9525"' : ' w="0"'}>${color ? fill(color) : "<a:noFill/>"}</a:${name}>`;
        const h = shape.rows.reduce((sum, row) => sum + row.h, 0);
        return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Таблица ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${frame({ ...shape, h }, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${shape.cols.map((col) => `<a:gridCol w="${emu(col)}"/>`).join("")}</a:tblGrid>${shape.rows.map((row, r) => `<a:tr h="${emu(row.h)}">${row.cells.map((cell) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${body([cell])}</a:txBody><a:tcPr marL="${emu(10)}" marR="${emu(10)}" marT="${emu(shape.pad)}" marB="${emu(shape.pad)}">${edge("lnL", null)}${edge("lnR", null)}${edge("lnT", null)}${edge("lnB", shape.line)}${r ? "<a:noFill/>" : fill(shape.headFill)}</a:tcPr></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
      }
      const title = shape.role === "title", page = shape.role === "page";
      const inside = page ? `<a:p><a:pPr algn="r"/><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ru-RU" sz="1000">${fill(theme.muted)}<a:latin typeface="${FONT}"/></a:rPr><a:t>${index + 1}</a:t></a:fld></a:p>` : body(shape.paras);
      return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${title ? "Заголовок" : page ? "Номер" : "Текст"} ${id}"/><p:cNvSpPr${title || page ? "" : ' txBox="1"'}><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${title ? '<p:ph type="title"/>' : page ? '<p:ph type="sldNum" sz="quarter" idx="12"/>' : ""}</p:nvPr></p:nvSpPr><p:spPr>${frame(shape)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${shape.valign === "middle" ? "ctr" : shape.valign === "bottom" ? "b" : "t"}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${inside}</p:txBody></p:sp>`;
    };
    const shapes = scene.shapes.map((shape, i) => draw(shape, i + 2)).join("");
    put(`ppt/slides/slide${index + 1}.xml`, `<p:sld ${NS}><p:cSld name="${xml(scene.title)}"><p:bg><p:bgPr>${fill(scene.bg)}<a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    put(`ppt/slides/_rels/slide${index + 1}.xml.rels`, `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`);
  });
  const relations = (items: [string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${type.startsWith("http") ? type : `${REL}/${type}`}" Target="${target}"/>`).join("")}</Relationships>`;
  const place = (type: string, id: number, name: string, x: number, y: number, w: number, h: number, extra = "") => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${extra}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/><a:p>${type === "sldNum" ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ru-RU" sz="1000"/><a:t>‹#›</a:t></a:fld>' : `<a:r><a:rPr lang="ru-RU"/><a:t>${name}</a:t></a:r>`}</a:p></p:txBody></p:sp>`;
  const tree = (inside: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree>`;
  const holders = place("title", 2, "Заголовок", 56, 44, 848, 60) + place("sldNum", 3, "Номер", 844, 506, 60, 16, ' sz="quarter" idx="12"');
  put("ppt/slideLayouts/slideLayout1.xml", `<p:sldLayout ${NS} type="titleOnly" preserve="1"><p:cSld name="Заголовок и содержимое">${tree(holders)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  put("ppt/slideLayouts/_rels/slideLayout1.xml.rels", relations([["slideMaster", "../slideMasters/slideMaster1.xml"]]));
  const levels = (size: number, bold: boolean) => Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="${i * 342900}" algn="l"><a:defRPr sz="${size}"${bold ? ' b="1"' : ""}><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${i + 1}pPr>`).join("");
  put("ppt/slideMasters/slideMaster1.xml", `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr>${fill(theme.paper)}<a:effectLst/></p:bgPr></p:bg>${tree(place("title", 2, "Заголовок", 56, 44, 848, 60) + place("body", 4, "Текст", 56, 130, 848, 360, ' idx="1"') + place("sldNum", 3, "Номер", 844, 506, 60, 16, ' sz="quarter" idx="4"'))}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${levels(3000, true)}</p:titleStyle><p:bodyStyle>${levels(2000, false)}</p:bodyStyle><p:otherStyle>${levels(1800, false)}</p:otherStyle></p:txStyles></p:sldMaster>`);
  put("ppt/slideMasters/_rels/slideMaster1.xml.rels", relations([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]]));
  const swatch = (name: string, color: string) => `<a:${name}><a:srgbClr val="${color}"/></a:${name}>`;
  put("ppt/theme/theme1.xml", `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="VVVion"><a:themeElements><a:clrScheme name="VVVion">${swatch("dk1", theme.ink)}${swatch("lt1", theme.paper)}${swatch("dk2", theme.deep)}${swatch("lt2", theme.soft)}${swatch("accent1", theme.accent)}${swatch("accent2", "0B7A55")}${swatch("accent3", "B9500B")}${swatch("accent4", "6A3FCB")}${swatch("accent5", "BE2B3A")}${swatch("accent6", "3D4756")}${swatch("hlink", theme.accent)}${swatch("folHlink", theme.muted)}</a:clrScheme><a:fontScheme name="VVVion"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="VVVion"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  put("ppt/presentation.xml", `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${list.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${emu(W)}" cy="${emu(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  put("ppt/_rels/presentation.xml.rels", relations([["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"], ...list.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`])]));
  put("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${list.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  put("docProps/core.xml", core(info));
  put("_rels/.rels", relations([["officeDocument", "ppt/presentation.xml"], ["http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"]]));
  return zipSync(files, { level: 6 });
}

export const core = (info: { title: string; author: string; now: Date }) => {
  const at = `${info.now.toISOString().slice(0, 19)}Z`;
  return `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(info.title)}</dc:title><dc:creator>${xml(info.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${at}</dcterms:modified></cp:coreProperties>`;
};
