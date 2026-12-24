export type MegaUrlJob = { id: string; name: string; size: number; done: number; state: "run" | "ok" | "error"; error: string };

export function megaUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Вставьте прямую ссылку на файл"); }
  if (raw.length > 4_000 || url.protocol !== "https:" || url.username || url.password) throw new Error("Нужна ссылка, которая начинается с https://");
  url.hash = "";
  return url.toString();
}

const decode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

/** The name from the answer of the server, else from the address. The extension survives a long name. */
export function nameFromAnswer(headers: Headers, address: string): string {
  const disposition = headers.get("content-disposition") ?? "";
  const wide = /filename\*\s*=\s*utf-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition);
  const last = new URL(address).pathname.split("/").filter(Boolean).at(-1) ?? "";
  const raw = (wide ? decode(wide.trim()) : plain ? decode((plain[1] ?? plain[2] ?? "").trim()) : decode(last)).split(/[\\/]/).at(-1) ?? "";
  const clean = raw.replace(/[^\p{L}\p{N}._ ()-]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  if (!clean) return "file";
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(clean)?.[0] ?? "";
  return clean.length <= 80 ? clean : clean.slice(0, 80 - ext.length).trim() + ext;
}

/** The whole size: from "bytes 0-9/500" of a partial answer or from the length of a full one. */
export function sizeFromAnswer(status: number, headers: Headers): number | null {
  const raw = status === 206 ? /^bytes \d+-\d+\/(\d+)$/i.exec(headers.get("content-range") ?? "")?.[1] : headers.get("content-length");
  const size = Number(raw);
  return raw && Number.isSafeInteger(size) && size > 0 ? size : null;
}

/** Many "download" links open a page with a button. That page must not be saved as the file. */
export function isPageInstead(headers: Headers, name: string): boolean {
  return /^text\/html\b/i.test(headers.get("content-type") ?? "") && !/\.html?$/i.test(name) && !headers.has("content-disposition");
}
