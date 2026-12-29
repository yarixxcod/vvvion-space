import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

/**
 * Sealed text: "vvs1.<key>.<base64 of iv + tag + bytes>", AES-256-GCM. The seal is tied to its place, so a sealed text moved
 * to another message, another chat or another piece of a file does not open.
 */
const MARK = "vvs1.";
const SEALED = /^vvs1\.([A-Za-z0-9_-]{12})\.([A-Za-z0-9+/]+={0,2})$/;

export const isSealed = (value: string | null | undefined): value is string => typeof value === "string" && value.startsWith(MARK) && SEALED.test(value);
export const keyIdOf = (value: string): string => value.slice(MARK.length, MARK.length + 12);
/** Every sealed value begins so; for a question to the database. */
export const SEALED_LIKE = `${MARK}%`;

export type Master = { key: Buffer; print: string };
/** The key of the settings: 32 bytes in base64 or in hex. Null: it is empty or spoiled. */
export function masterOf(value: string | undefined): Master | null {
  const word = value?.trim() ?? "";
  const raw = /^[0-9a-f]{64}$/i.test(word) ? Buffer.from(word, "hex") : /^[A-Za-z0-9+/_-]{43}=?$/.test(word) ? Buffer.from(word, "base64") : null;
  if (!raw || raw.length !== 32) return null;
  return { key: Buffer.from(hkdfSync("sha256", raw, Buffer.alloc(0), "vvvion/chat-seal/wrap/v1", 32)), print: createHash("sha256").update("vvvion/chat-seal/print/v1").update(raw).digest("base64url").slice(0, 16) };
}

function lock(key: Buffer, place: string, bytes: Buffer): Buffer {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(place));
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function unlock(key: Buffer, place: string, sealed: Buffer): Buffer {
  if (sealed.length < 28) throw new Error("seal");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
  decipher.setAAD(Buffer.from(place));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

export function newKey(master: Master, scope: string): { id: string; key: Buffer; wrapped: string } {
  const id = randomBytes(9).toString("base64url"), key = randomBytes(32);
  return { id, key, wrapped: wrapKey(master, scope, id, key) };
}
export const wrapKey = (master: Master, scope: string, id: string, key: Buffer): string => lock(master.key, `key|${scope}|${id}`, key).toString("base64");
export const unwrapKey = (master: Master, scope: string, id: string, wrapped: string): Buffer => unlock(master.key, `key|${scope}|${id}`, Buffer.from(wrapped, "base64"));

export const sealBytes = (id: string, key: Buffer, place: string, bytes: Buffer): string => `${MARK}${id}.${lock(key, `${id}|${place}`, bytes).toString("base64")}`;
export function openBytes(key: Buffer, place: string, value: string): Buffer {
  const parts = SEALED.exec(value);
  if (!parts) throw new Error("seal");
  return unlock(key, `${parts[1]}|${place}`, Buffer.from(parts[2]!, "base64"));
}

/** The places a value may stand in. */
export const messagePlace = (id: string) => `message|${id}`;
export const filePlace = (id: string, index: number | "whole") => `file|${id}|${index}`;

/** What the database must still know about a message without reading it. */
export function refsOf(body: string): string[] {
  const refs = new Set<string>();
  if (/https?:\/\//i.test(body)) refs.add("link");
  for (const mark of body.matchAll(/⟦mega:([0-9a-f-]{36})⟧/gi)) refs.add(`mega:${mark[1]!.toLowerCase()}`);
  return [...refs];
}
