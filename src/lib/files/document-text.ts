import { officeKind, readOffice, readWorkbook } from "./office-preview.ts";
import { readPdf } from "./pdf-text.ts";
import { READABLE_MAX } from "./readable.ts";


export type DocumentText = { text: string; pages?: number; problem?: string };

/** The words of a PDF, Word, PowerPoint, Excel, OpenDocument or RTF file. */
export function documentText(name: string, bytes: Uint8Array, mime = ""): DocumentText {
  const pdf = officeKind(name) === "pdf" || mime === "application/pdf" || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46);
  if (bytes.length > READABLE_MAX) return { text: "", problem: "Документ больше 12 МБ, текст не извлечён." };
  if (pdf) {
    const { text, pages, problem } = readPdf(bytes);
    return { text, pages, ...(problem ? { problem: { scan: "В PDF нет текстового слоя: это скан или картинки. Пришли страницы картинками.", locked: "PDF защищён паролем, текст не прочитан.", broken: "PDF повреждён или устроен необычно, текст не прочитан." }[problem] } : {}) };
  }
  if (officeKind(name) === "xlsx") { const text = readWorkbook(bytes); return text ? { text } : { text: "", problem: "В таблице не нашлось данных." }; }
  const view = readOffice(name, bytes);
  const text = view?.kind === "text" ? view.text : view?.kind === "table" ? view.rows.map((row) => row.join(" | ")).join("\n") : "";
  return text ? { text } : { text: "", problem: "Текст из этого файла не прочитан." };
}
