import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key() {
  const secret = process.env.MCP_TOKEN_KEY?.trim() || process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error("MCP_STORAGE_UNAVAILABLE");
  return createHash("sha256").update("vvvion.mcp.credentials.v1\0").update(secret).digest();
}

function binding(actorId: string, endpoint: string) {
  return Buffer.from(JSON.stringify([actorId, endpoint]));
}

export function normalizeMcpToken(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const token = input.trim();
  if (!token) return undefined;
  if (token.length > 2048 || !/^[A-Za-z0-9._~+/-]+=*$/.test(token)) throw new Error("MCP_INVALID_TOKEN");
  return token;
}

export function sealMcpToken(token: string, actorId: string, endpoint: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(binding(actorId, endpoint));
  const data = Buffer.concat([cipher.update(token), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}

export function openMcpToken(sealed: string, actorId: string, endpoint: string): string {
  const parts = sealed.split(".");
  if (parts.length !== 3) throw new Error("MCP_STORAGE_UNAVAILABLE");
  const [iv, tag, data] = parts.map((part) => Buffer.from(part, "base64url"));
  if (iv.length !== 12 || tag.length !== 16 || !data.length) throw new Error("MCP_STORAGE_UNAVAILABLE");
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAAD(binding(actorId, endpoint));
  decipher.setAuthTag(tag);
  const token = normalizeMcpToken(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"));
  if (!token) throw new Error("MCP_STORAGE_UNAVAILABLE");
  return token;
}
