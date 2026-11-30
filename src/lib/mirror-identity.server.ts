import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { MAIN_HOST, MIRROR_HOST } from "./site-hosts.ts";

const MIRROR_HOSTS = new Set([
  MIRROR_HOST, "vvvion-mirror.layero.app", "sauerkraut-neat-kangaroo.abasthan.app",
]);
const WINDOW_MS = 30_000;
const MAX_NONCES = 10_000;
const nonces = new Map<string, number>();
let sweepAt = 0;

export type MirrorIdentity = { host: string; ip: string; country: string };

const runtime = globalThis as typeof globalThis & {
  __vvvionMirrorContext?: AsyncLocalStorage<MirrorIdentity | undefined>;
};
export const mirrorContext = runtime.__vvvionMirrorContext ??= new AsyncLocalStorage();

type MirrorRequest = { method: string; headers: Headers };

export function verifyMirror(
  request: MirrorRequest,
  url: URL,
  secret = process.env.MIRROR_PROXY_SECRET,
  now = Date.now(),
): (MirrorIdentity & { nonce: string; expires: number }) | undefined {
  if (!secret || Buffer.byteLength(secret) < 32 || url.hostname !== MAIN_HOST) return undefined;
  const { headers, method } = request;
  const host = headers.get("x-vvvion-mirror-host") || "";
  const time = headers.get("x-vvvion-mirror-time") || "";
  const nonce = headers.get("x-vvvion-mirror-nonce") || "";
  const signature = headers.get("x-vvvion-mirror-signature") || "";
  const ip = headers.get("x-vvvion-mirror-ip") || "";
  const country = headers.get("x-vvvion-mirror-country") || "";
  if (!MIRROR_HOSTS.has(host) || !/^\d{13}$/.test(time) ||
      !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(signature) ||
      (ip && !isIP(ip)) || (country && !/^[A-Z]{2}$/.test(country))) return undefined;
  const age = now - Number(time);
  if (age > WINDOW_MS || age < -5_000) return undefined;

  const payload = JSON.stringify(["vvvion-mirror/1.1", time, host, method, url.pathname + url.search, nonce, ip, country]);
  const expected = createHmac("sha256", secret).update(payload).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return undefined;
  return { host, ip, country, nonce, expires: Number(time) + WINDOW_MS };
}

export function reserveMirrorNonce(identity: { nonce: string; expires: number }, now = Date.now()) {
  if (sweepAt <= now) {
    for (const [nonce, expires] of nonces) {
      if (expires < now) nonces.delete(nonce);
    }
    sweepAt = now + 5_000;
  }
  if (nonces.has(identity.nonce) || nonces.size >= MAX_NONCES) return false;
  nonces.set(identity.nonce, identity.expires);
  return true;
}

export function signedMirrorOrigin(): string | undefined {
  return mirrorContext.getStore()?.host === MIRROR_HOST ? `https://${MIRROR_HOST}` : undefined;
}

// Forwarded headers on Vercel describe its connecting proxy. A mirror can
// replace that address only with signed data from an explicitly trusted ingress.
export function clientAddress(request: Request, fallback = ""): string {
  const identity = mirrorContext.getStore();
  if (identity?.ip) return identity.ip;
  return request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() || fallback;
}

export function mirrorAuthRequest(request: Request): Request {
  const origin = signedMirrorOrigin();
  if (!origin) return request;
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set("host", MIRROR_HOST);
  headers.set("x-forwarded-host", MIRROR_HOST);
  headers.set("x-forwarded-proto", "https");
  const identity = mirrorContext.getStore();
  if (identity?.ip) {
    headers.set("x-forwarded-for", identity.ip);
    headers.set("x-real-ip", identity.ip);
  }
  // This changes the externally visible URL while preserving the client's
  // original Origin, Referer and Fetch Metadata for Better Auth's checks.
  return new Request(origin + url.pathname + url.search, {
    method: request.method,
    headers,
    body: request.body,
    signal: request.signal,
    ...(request.body ? { duplex: "half" } : {}),
  });
}
