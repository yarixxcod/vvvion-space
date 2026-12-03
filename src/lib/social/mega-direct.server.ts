import { createHmac, hkdfSync } from "node:crypto";

export const MEGA_LINK_TTL_SECONDS = 300;
export type MegaDisposition = "inline" | "attachment";

type SignedBlob = {
  method: "GET" | "HEAD" | "PUT";
  path: string;
  name: string;
  disposition: MegaDisposition;
  mime: string;
  part?: { offset: number; length: number };
};

export function signMegaBlob(
  base: string, token: string, blob: SignedBlob, now = Math.floor(Date.now() / 1000),
): string {
  const url = new URL(blob.path, base);
  const exp = String(now + MEGA_LINK_TTL_SECONDS);
  const parts = [blob.method, url.pathname, exp, blob.name, blob.disposition, blob.mime];
  const query = new URLSearchParams({ exp, name: blob.name, d: blob.disposition, mime: blob.mime });
  if (blob.part) {
    const offset = String(blob.part.offset);
    const length = String(blob.part.length);
    query.set("off", offset);
    query.set("len", length);
    parts.push(offset, length);
  }
  const signingKey = Buffer.from(hkdfSync("sha256", token, Buffer.alloc(32), "vvvion-mega-direct/v1", 32));
  query.set("sig", createHmac("sha256", signingKey).update(JSON.stringify(parts)).digest("hex"));
  url.search = query.toString();
  return url.toString();
}
