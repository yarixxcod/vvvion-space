/** Turns fenced blocks of a chat into named, versioned artifacts. Pure: shared by the chat, the gallery and tests. */
export type ArtifactKind = "html" | "svg" | "document" | "code" | "file";
/** The content of a "file" artifact: where the finished file lies on the Disk. */
export type ArtifactFile = { url: string; name: string; bytes: number };
export type ArtifactVersion = { messageId: string; at: number; code: string };
export type Artifact = {
  key: string;
  title: string;
  kind: ArtifactKind;
  lang: string;
  chatId: string;
  chatTitle: string;
  updatedAt: number;
  versions: ArtifactVersion[];
};
export type ArtifactMessage = { id: string; role: "user" | "assistant"; content: string; createdAt: number };
type Fence = { lang: string; info: string; code: string };

const SERVICE_LANG = /^(vvvion|calc|ascii|ask|question|steps?|diff|output|log|text|txt|plain)/i;
const CODE_LINES = 25;

export function fencedBlocks(text: string): Fence[] {
  const out: Fence[] = [];
  if (!text.includes("```") && !text.includes("~~~")) return out;
  let open: { mark: string; lang: string; info: string; lines: string[] } | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!open) {
      const start = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)([^`]*)$/.exec(line);
      if (start) open = { mark: start[1], lang: start[2].toLowerCase(), info: start[3].trim(), lines: [] };
      continue;
    }
    const end = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
    if (end && end[1][0] === open.mark[0] && end[1].length >= open.mark.length) {
      out.push({ lang: open.lang, info: open.info, code: open.lines.join("\n").replace(/\n$/, "") });
      open = null;
    } else open.lines.push(line);
  }
  return out;
}

export function artifactKind(lang: string, code: string): ArtifactKind | null {
  const key = lang.toLowerCase();
  const body = code.trim();
  if (SERVICE_LANG.test(key)) return null;
  if (key === "svg" || ((!key || key === "xml" || key === "html") && /^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(body)))
    return body.length >= 80 ? "svg" : null;
  if (key === "html" || key === "htm" || (!key && /^\s*(<!doctype html|<html)/i.test(body)))
    return body.length >= 160 ? "html" : null;
  if (key === "md" || key === "markdown") return body.length >= 400 ? "document" : null;
  return key && body.split("\n").length >= CODE_LINES ? "code" : null;
}

function clean(value: string | undefined): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[«»]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/** Empty when the content has no name of its own. */
export function artifactTitle(kind: ArtifactKind, code: string, info = ""): string {
  if (kind === "html" || kind === "svg") {
    return clean(/<title[^>]*>([\s\S]{1,200}?)<\/title>/i.exec(code)?.[1]) || clean(/<h1[^>]*>([\s\S]{1,300}?)<\/h1>/i.exec(code)?.[1]);
  }
  if (kind === "document") return clean(/^#{1,3}\s+(.+)$/m.exec(code)?.[1]?.replace(/[*_`]/g, ""));
  const named = /([\w.-]+\.[a-z][a-z0-9]{0,5})/i.exec(info)?.[1]
    ?? /^\s*(?:\/\/|#|--|\/\*|<!--)\s*(?:file(?:name)?:\s*)?([\w./-]+\.[a-z][a-z0-9]{0,5})\b/i.exec(code.split("\n", 1)[0] ?? "")?.[1];
  return clean(named);
}

/** A nameless script is easier to recognise by its first comment than by "bash". */
export function artifactHeading(item: Pick<Artifact, "title" | "kind" | "lang" | "versions">): string {
  if (item.kind !== "code" || !item.title.startsWith(item.lang) || !/^(?: \d+)?$/.test(item.title.slice(item.lang.length))) return item.title;
  const code = item.versions[item.versions.length - 1]?.code ?? "";
  const note = /^\s*(?:\/\/|#(?!!)|--)\s*(\S.{2,79})$/m.exec(code.split("\n", 6).join("\n"))?.[1];
  return note ? clean(note) || item.title : item.title;
}

/** Readable first lines of a Markdown document for a small thumbnail. */
export function documentExcerpt(code: string): string {
  return code.slice(0, 1_600).split("\n")
    .filter((line) => !/^\s*(?:\|?[\s:|-]+\|?|```.*)$/.test(line))
    .map((line) => line.replace(/^\s*(?:#{1,6}|>)\s+/, "").replace(/^\s*[-*+]\s+/, "• ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s*\|\s*/g, " · ")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, ""))
    .join("\n").trim().slice(0, 700);
}

const FALLBACK: Record<ArtifactKind, string> = { html: "HTML", svg: "SVG", document: "Markdown", code: "Code", file: "File" };

export function artifactFile(item: Pick<Artifact, "kind" | "versions">): ArtifactFile | null {
  if (item.kind !== "file") return null;
  try {
    const file = JSON.parse(item.versions.at(-1)?.code ?? "") as ArtifactFile;
    return /^\/api\/(?:disk|mega)\/[\w-]{8,80}$/.test(file.url) && typeof file.name === "string" ? file : null;
  } catch { return null; }
}

/** The project a Forge artifact was built from. */
export const forgeProjectOf = (key: string): string | null => /^forge:([\w-]{8,80})$/.exec(key)?.[1] ?? null;

/**
 * Which finished results of an ordinary chat are kept by themselves. A page, a drawing, a written document and a real file of code are work;
 * a snippet in an explanation is not. Anything the person asked to rework is work whatever its size.
 */
export function worthKeeping(item: Pick<Artifact, "kind" | "title" | "lang" | "versions">): boolean {
  if (item.versions.length > 1) return true;
  const code = item.versions.at(-1)?.code.trim() ?? "";
  if (item.kind === "html") return code.length >= 400;
  if (item.kind === "svg") return code.length >= 300;
  if (item.kind === "document") return code.length >= 1_200 || (code.length >= 500 && (code.match(/^#{1,3}\s/gm)?.length ?? 0) >= 2);
  if (item.kind !== "code") return false;
  const lines = code.split("\n").length;
  return lines >= 60 || (lines >= CODE_LINES && /\.[a-z][a-z0-9]{0,5}$/i.test(item.title));
}

export function extractArtifacts(chat: { id: string; title: string; messages: readonly ArtifactMessage[] }): Artifact[] {
  const found = new Map<string, Artifact>();
  let request = "";
  for (const message of chat.messages) {
    if (message.role === "user") {
      request = message.content;
      continue;
    }
    fencedBlocks(message.content).forEach((block, index) => {
      const kind = artifactKind(block.lang, block.code);
      if (!kind) return;
      const own = artifactTitle(kind, block.code, block.info);
      // A revision asked for by name stays one artifact even if the model renames it.
      const revised = [...found.values()].find((item) => item.kind === kind && request.includes(`«${item.title}»`));
      if (revised) request = "";
      const lang = block.lang || (kind === "code" ? "text" : kind === "document" ? "md" : kind);
      const title = own || `${kind === "code" ? lang : FALLBACK[kind]}${index ? ` ${index + 1}` : ""}`;
      const key = revised?.key ?? `${chat.id}:${kind}:${title.toLowerCase()}`;
      const version = { messageId: message.id, at: message.createdAt, code: block.code };
      const current = found.get(key);
      if (!current) {
        found.set(key, { key, title, kind, lang, chatId: chat.id, chatTitle: chat.title, updatedAt: version.at, versions: [version] });
      } else if (current.versions.at(-1)?.code !== version.code) {
        current.versions.push(version);
        current.updatedAt = Math.max(current.updatedAt, version.at);
      }
    });
  }
  return [...found.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function findArtifact(list: readonly Artifact[], code: string): { artifact: Artifact; version: number } | null {
  const wanted = code.trim();
  for (const artifact of list) {
    const version = artifact.versions.map((item) => item.code.trim()).lastIndexOf(wanted);
    if (version >= 0) return { artifact, version };
  }
  return null;
}

const EXTENSIONS: Record<string, string> = {
  javascript: "js", typescript: "ts", python: "py", bash: "sh", shell: "sh", markdown: "md", yaml: "yml", rust: "rs", csharp: "cs", "c++": "cpp", text: "txt",
};

export function artifactFileName(item: Pick<Artifact, "title" | "kind" | "lang">): string {
  const base = item.title.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 60) || "artifact";
  if (item.kind === "code" && /\.[a-z][a-z0-9]{0,5}$/i.test(base)) return base;
  const ext = item.kind === "document" ? "md" : item.kind === "code" ? EXTENSIONS[item.lang] ?? (/^[a-z0-9]{1,6}$/.test(item.lang) ? item.lang : "txt") : item.kind;
  return `${base}.${ext}`;
}

export function artifactPreview(kind: ArtifactKind, code: string): string {
  if (kind === "html") {
    return /<html[\s>]|<!doctype/i.test(code)
      ? code
      : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${code}</body></html>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#fff}body{display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;max-height:100%}</style></head><body>${code}</body></html>`;
}

export function revisePrompt(title: string, wish: string): string {
  return `Доработай артефакт «${title}»: ${wish.trim()}\n\nВерни полную новую версию одним блоком кода.`;
}
