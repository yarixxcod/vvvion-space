import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** One-time codes of authenticator apps: RFC 6238 with SHA-1, six digits and thirty seconds, which every such app understands. */
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += LETTERS[(value >>> (bits - 5)) & 31]; bits -= 5; } value &= (1 << bits) - 1; }
  return bits ? out + LETTERS[(value << (5 - bits)) & 31] : out;
}
export function unbase32(text: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const letter of text.toUpperCase().replace(/[\s=-]/g, "")) {
    const at = LETTERS.indexOf(letter);
    if (at < 0) throw new Error("base32");
    value = (value << 5) | at; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}
export const newSecret = () => base32(randomBytes(20));
export const slotOf = (now: number) => Math.floor(now / 30_000);
export function codeAt(secret: string, slot: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(slot));
  const hash = createHmac("sha1", unbase32(secret)).update(counter).digest(), at = hash[19]! & 15;
  return String((hash.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** The slot the code belongs to, a neighbouring one included: clocks differ. Null: it is wrong. */
export function slotOfCode(secret: string, code: string, now: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  let found: number | null = null;
  for (const slot of [slotOf(now), slotOf(now) - 1, slotOf(now) + 1]) if (timingSafeEqual(Buffer.from(codeAt(secret, slot)), Buffer.from(code))) found ??= slot;
  return found;
}
export const otpAddress = (secret: string, account: string) => `otpauth://totp/${encodeURIComponent("VVVion")}:${encodeURIComponent(account)}?secret=${secret}&issuer=VVVion&algorithm=SHA1&digits=6&period=30`;
