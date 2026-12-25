import { agentName, createAgentFolder, saveAgentBytes } from "@/lib/ai/agent-files.server";
import { getSql } from "@/lib/db";
import { FORMATS, makeDocument, MIME, pictureSources, type Format } from "@/lib/files/make/index";
import { COLORS, isColor } from "@/lib/files/make/theme";

const MAX_DOCUMENTS = 6;
const MAX_FILES = 12;
const MAX_CONTENT = 90_000;
const MAX_BYTES = 12 * 1024 * 1024;

export const DOCUMENTS_TOOL = {
  type: "function" as const,
  function: {
    name: "make_documents",
    description: `Собрать настоящие файлы PDF, Word (docx), PowerPoint (pptx) и Excel (xlsx) и сохранить их на Диск. До ${MAX_DOCUMENTS} разных документов за вызов, каждый сразу в нескольких formats. Большие документы (больше 10 слайдов или 6000 знаков) делай по одному за вызов. content — Markdown на языке документа: заголовки, списки, таблицы, цитаты, **жирный**, ссылки, картинки ![подпись](/api/disk/ID) с Диска или из generate_image. Диаграмма: блок \`\`\`chart, в нём первая строка — заголовок, дальше «Подпись: 45 %». В презентации «## » начинает новый слайд, «# » — разделитель частей; список «- **Название** — пояснение» (2–6 пунктов) становится карточками, «- **45 %** — пояснение» — крупными цифрами, два-три «### » на слайде — колонками. Титульный слайд собирается из title и subtitle, в content его не пиши. Excel: каждый «## » с таблицей Markdown под ним — отдельный лист; числа, проценты и суммы с валютой становятся числами; формулы пиши как в Excel на английском: =SUM(B2:B9), первая строка листа — заголовки таблицы, если над ней нет текста.`,
    parameters: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Имя папки на Диске, если файлов несколько" },
        documents: {
          type: "array", minItems: 1, maxItems: MAX_DOCUMENTS,
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Имя файла без расширения" },
              kind: { type: "string", enum: ["presentation", "document"] },
              formats: { type: "array", items: { type: "string", enum: [...FORMATS] }, minItems: 1, maxItems: 4 },
              title: { type: "string" },
              subtitle: { type: "string" },
              author: { type: "string", description: "Автор или дата, если нужны" },
              color: { type: "string", enum: [...COLORS] },
              dark: { type: "boolean", description: "Тёмные слайды" },
              content: { type: "string" },
            },
            required: ["name", "kind", "formats", "title", "content"],
          },
        },
      },
      required: ["documents"],
      additionalProperties: false,
    },
  },
};

const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Only the person's own pictures from Disk; nothing is fetched from the internet here. */
async function loadPictures(userId: string, sources: string[]): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const wanted = sources.slice(0, 12).flatMap((src) => { const id = /^(?:https:\/\/vvvion\.space)?\/api\/disk\/([A-Za-z0-9_-]{8,80})(?:\?.*)?$/.exec(src)?.[1]; return id ? [{ src, id }] : []; });
  if (!wanted.length) return out;
  const sql = await getSql();
  let total = 0;
  for (const { src, id } of wanted) {
    const [row] = await sql<{ data: string }>`select data from disk_files where id = ${id} and user_id = ${userId} and mime in ('image/png', 'image/jpeg') and bytes <= 6000000`;
    if (!row) continue;
    const bytes = new Uint8Array(Buffer.from(row.data, "base64"));
    total += bytes.length;
    if (total > 16_000_000) break;
    out.set(src, bytes);
  }
  return out;
}

export async function saveDocuments(
  userId: string, args: Record<string, unknown>,
  options: { folder: { id: string; storage: "disk" | "mega" } | null; signal?: AbortSignal; check: () => void },
) {
  const list = Array.isArray(args.documents) ? args.documents : [args];
  if (!list.length) throw new Error("Передай documents");
  let folder = options.folder, folderInfo: { id: string; name: string; storage: "disk" | "mega"; created?: boolean } | undefined;
  const files: Record<string, unknown>[] = [];
  let count = 0;
  for (const item of list.slice(0, MAX_DOCUMENTS)) {
    const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const title = line(row.title, 200) || line(row.name, 200);
    const wanted = [row.formats, row.format].flat().map((value) => String(value ?? "").toLowerCase().replace(/^\./, "").replace(/^doc$|^word$/, "docx").replace(/^ppt$|^powerpoint$/, "pptx").replace(/^xls$|^excel$/, "xlsx"));
    const formats = FORMATS.filter((format) => wanted.includes(format));
    const base = (line(row.name, 75) || title || "Документ").replace(/\.(?:pdf|docx?|pptx?|xlsx?)$/i, "").replace(/[/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Документ";
    const content = typeof row.content === "string" ? row.content : "";
    if (!content.trim() || content.length > MAX_CONTENT) { files.push({ name: base, error: content ? "content длиннее 90 000 знаков, раздели на части" : "Нет content" }); continue; }
    const images = await loadPictures(userId, pictureSources(content));
    for (const format of (formats.length ? formats : ["pdf"]) as Format[]) {
      const name = agentName(`${base}.${format}`);
      try {
        if (count >= MAX_FILES) throw new Error(`Не больше ${MAX_FILES} файлов за вызов`);
        count += 1;
        options.check();
        const made = makeDocument({
          format, kind: row.kind === "document" ? "document" : "presentation", title, subtitle: line(row.subtitle, 300), author: line(row.author, 120),
          content, images, dark: row.dark === true, ...(isColor(row.color) ? { color: row.color } : {}),
        });
        if (made.bytes.length > MAX_BYTES) throw new Error("Файл получился больше 12 МБ, убери часть картинок");
        if (!folderInfo && typeof args.folder === "string" && args.folder.trim()) {
          folderInfo = { ...(await createAgentFolder(userId, "disk", agentName(line(args.folder, 75).replace(/[/\\]+/g, " ")), null, options.signal)) };
          folder = folderInfo;
        }
        const storage = folder?.storage ?? "disk";
        const saved = await saveAgentBytes(userId, storage, name, MIME[format], made.bytes, folder?.id ?? null, options.signal);
        files.push({ ...saved, ...(made.pages ? { pages: made.pages } : {}), ...(made.warnings.length ? { warnings: made.warnings } : {}) });
      } catch (error) {
        files.push({ name, error: error instanceof Error ? error.message : "Не сохранилось" });
      }
      // Several files in a row must not hold up everyone else on a small server.
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  return {
    ...(folderInfo ? { folder: folderInfo } : {}), files,
    note: `Готовы только файлы с saved=true, у остальных причина в error.${list.length > MAX_DOCUMENTS ? ` За вызов сделано ${MAX_DOCUMENTS} документов, остальные передай следующим вызовом.` : ""} В итоге дай ссылки url. Содержание файлов в чат не повторяй.`,
  };
}
