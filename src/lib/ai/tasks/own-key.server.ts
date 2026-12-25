import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** A person's own API. A background job outlives the request that brought the key, so the key waits
 * in the job's row encrypted, tied to this person and this job, and is erased when the job is over. */
export type OwnApi = { url: string; secret: string; headers: { name: string; value: string }[] };

function key() {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) throw new Error("STORAGE_UNAVAILABLE");
  return createHash("sha256").update("vvvion.agent.own-api.v1\0").update(secret).digest();
}
const binding = (userId: string, taskId: string) => Buffer.from(JSON.stringify([userId, taskId]));

export function sealOwnApi(api: OwnApi, userId: string, taskId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(binding(userId, taskId));
  const data = Buffer.concat([cipher.update(JSON.stringify(api), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}

export function openOwnApi(sealed: string, userId: string, taskId: string): OwnApi {
  const [iv, tag, data] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
  if (iv?.length !== 12 || tag?.length !== 16 || !data?.length) throw new Error("STORAGE_UNAVAILABLE");
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAAD(binding(userId, taskId));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")) as OwnApi;
}
