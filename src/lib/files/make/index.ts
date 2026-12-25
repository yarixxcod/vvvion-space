import { parseBlocks, plain, toSlides, type Block } from "./blocks.ts";
import { missingShare } from "./font.ts";
import { pagesPdf, slidesPdf } from "./pdf.ts";
import { readPicture, type Picture } from "./picture.ts";
import { pptx } from "./pptx.ts";
import { scenes } from "./scene.ts";
import { isColor, theme, type ColorName } from "./theme.ts";
import { workbook } from "./sheet.ts";
import { word } from "./word.ts";

export const FORMATS = ["pdf", "docx", "pptx", "xlsx"] as const;
export type Format = (typeof FORMATS)[number];
export const MIME: Record<Format, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export type DocumentInput = {
  format: Format; kind: "document" | "presentation"; title: string; subtitle?: string; author?: string; content: string;
  color?: ColorName; dark?: boolean; images?: Map<string, Uint8Array>; now?: Date;
};
export type Made = { bytes: Uint8Array; pages: number | null; warnings: string[] };

/** Addresses of the pictures a document wants, before it is built. */
export function pictureSources(content: string): string[] {
  return [...new Set(parseBlocks(content).flatMap((block) => (block.t === "image" ? [block.src] : [])))];
}

export function makeDocument(input: DocumentInput): Made {
  const warnings: string[] = [];
  let blocks = parseBlocks(input.content);
  const title = input.title.trim() || plain((blocks.find((block) => block.t === "heading") as Extract<Block, { t: "heading" }> | undefined)?.runs ?? []) || "Документ";
  // The model often repeats the title as the first heading.
  const first = blocks[0];
  if (first?.t === "heading" && (first.level === 1 || plain(first.runs).trim().toLowerCase() === title.toLowerCase())) {
    const same = plain(first.runs).trim().toLowerCase() === title.toLowerCase(), tops = blocks.filter((block) => block.t === "heading" && block.level === 1).length;
    // A single «# …» above the slides is the cover, even when it is worded differently.
    if (same || (input.kind === "presentation" && tops === 1 && blocks.some((block) => block.t === "heading" && block.level === 2))) blocks = blocks.slice(1);
  }
  if (!blocks.length) throw new Error("В content нет содержания");
  if (input.format === "xlsx") {
    const made = workbook({ blocks, title, author: input.author?.trim() ?? "", now: input.now ?? new Date(), theme: theme(isColor(input.color) ? input.color : "blue", false) });
    return { bytes: made.bytes, pages: null, warnings };
  }
  const pictures = new Map<string, Picture>();
  for (const src of new Set(blocks.flatMap((block) => (block.t === "image" ? [block.src] : [])))) {
    const bytes = input.images?.get(src), picture = bytes ? readPicture(bytes) : null;
    if (picture) pictures.set(src, picture);
    else warnings.push(`Картинка ${src.slice(0, 80)} не вставлена: нужен файл PNG или JPEG с Диска`);
  }
  blocks = blocks.filter((block) => block.t !== "image" || pictures.has(block.src));
  const colors = theme(isColor(input.color) ? input.color : "blue", input.dark === true && input.kind === "presentation" && input.format !== "docx");
  const about = { title, author: input.author?.trim() ?? "", now: input.now ?? new Date() }, subtitle = input.subtitle?.trim() ?? "";
  if (input.format === "pdf" && missingShare(input.content) > 0.05) throw new Error("В PDF есть буквы, которых нет во встроенном шрифте: поддерживаются кириллица, казахский и латиница. Для этого языка сделай docx или pptx.");
  if (input.format === "docx") {
    const slides = input.kind === "presentation" ? toSlides(blocks, title) : null;
    const bytes = word({ ...about, subtitle, theme: colors, pictures, ...(slides ? { slides } : { blocks: shift(blocks) }) });
    return { bytes, pages: slides ? slides.length + 1 : null, warnings };
  }
  if (input.kind === "presentation" || input.format === "pptx") {
    const list = scenes({ ...about, subtitle, slides: toSlides(blocks, title), theme: colors, pictures });
    if (list.length > 80) throw new Error("Получилось больше 80 слайдов. Раздели материал на несколько презентаций.");
    return { bytes: input.format === "pptx" ? pptx(list, colors, about) : slidesPdf(list, colors).bytes(about), pages: list.length, warnings };
  }
  const pdf = pagesPdf({ ...about, subtitle, blocks: shift(blocks), theme: colors, pictures });
  return { bytes: pdf.bytes(about), pages: pdf.pages.length, warnings };
}

/** Sections written from «##» on start at the first heading level. */
function shift(blocks: Block[]): Block[] {
  const top = Math.min(...blocks.map((block) => (block.t === "heading" ? block.level : 9)));
  return top > 1 && top < 9 ? blocks.map((block) => (block.t === "heading" ? { ...block, level: block.level - top + 1 } : block)) : blocks;
}
