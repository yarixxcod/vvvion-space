import { createCipheriv, createDecipheriv, createHmac, hkdfSync } from "node:crypto";
import { masterOf, type Master } from "./seal.ts";

/**
 * Keys of outside services in the database: "vvk1.<master>.<base64>". The same key always looks the same, so the database can still
 * compare them; every query of the site opens them by itself (lib/db.ts), so nothing else has to know.
 */
const SEALED = /^vvk1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9+/]+={0,2})$/;
const keys = new Map<string, { hide: Buffer; mark: Buffer }>();
const partsOf = (master: Master) => {
  let parts = keys.get(master.print);
  if (!parts) keys.set(master.print, parts = { hide: Buffer.from(hkdfSync("sha256", master.key, Buffer.alloc(0), "vvvion/secret/hide/v1", 32)), mark: Buffer.from(hkdfSync("sha256", master.key, Buffer.alloc(0), "vvvion/secret/mark/v1", 32)) });
  return parts;
};
const current = () => masterOf(process.env.VVVION_CHAT_KEY);
const all = () => [current(), ...(process.env.VVVION_CHAT_KEY_OLD ?? "").split(/[\s,]+/).map((word) => masterOf(word))].filter((one) => one !== null);

export function lockSecret(text: string): string {
  const master = current();
  if (!master || !text.trim() || SEALED.test(text)) return text;
  const { hide, mark } = partsOf(master), iv = createHmac("sha256", mark).update(text).digest().subarray(0, 12);
  const cipher = createCipheriv("aes-256-gcm", hide, iv), body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return `vvk1.${master.print}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}
/** What does not open stays as it is: saved again, it is not lost, and the right key brings it back. */
export function openSecret(value: string): string {
  const parts = SEALED.exec(value), master = parts && all().find((one) => one.print === parts[1]);
  if (!parts || !master) return value;
  const bytes = Buffer.from(parts[2]!, "base64"), decipher = createDecipheriv("aes-256-gcm", partsOf(master).hide, bytes.subarray(0, 12));
  try { decipher.setAuthTag(bytes.subarray(12, 28)); return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"); } catch { return value; }
}
/** Rows of any query, changed in place. */
export function openSecrets<T>(rows: T[]): T[] {
  for (const row of rows) if (row && typeof row === "object") for (const [name, value] of Object.entries(row)) if (typeof value === "string" && value.startsWith("vvk1.")) (row as Record<string, unknown>)[name] = openSecret(value);
  return rows;
}
export const lockedNow = (): string | null => { const master = current(); return master ? `vvk1.${master.print}.` : null; };
