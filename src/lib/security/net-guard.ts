import { lookup } from "node:dns/promises";
import { Agent, request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";

export type LookupFn = (host: string) => Promise<{ address: string; family: number }[]>;

const DEFAULT_LOOKUP: LookupFn = async (host) => {
  const rows = await lookup(host, { all: true, verbatim: true });
  return rows.map((row) => ({ address: row.address, family: row.family }));
};

export { hostMatches, hostInList } from "./net-host.ts";
import { hostInList } from "./net-host.ts";

function ipv4Blocked(parts: number[]): boolean {
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isBlockedIp(ip: string): boolean {
  let value = ip.toLowerCase().split("%")[0]?.replace(/^\[|\]$/g, "") ?? "";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  if (mapped?.[1]) value = mapped[1];
  if (value.includes(":")) {
    if (value === "::" || value === "::1") return true;
    const head = value.split(":")[0] || "";
    const n = Number.parseInt(head || "0", 16);
    if (Number.isNaN(n)) return true;
    if ((n & 0xfe00) === 0xfc00) return true;
    if ((n & 0xffc0) === 0xfe80) return true;
    if ((n & 0xffc0) === 0xfec0) return true;
    if ((n & 0xff00) === 0xff00) return true;
    if (value.startsWith("2001:db8")) return true;
    if (value.startsWith("100::")) return true;
    return false;
  }
  return ipv4Blocked(value.split(".").map((part) => Number(part)));
}

export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "metadata.google.internal" || host === "metadata.google.com") return true;
  if (isIP(host)) return isBlockedIp(host);
  return false;
}

/** Reusing a warm TLS connection saves two or three round trips per request.
 * Node keeps idle sockets for 5 seconds, less than the pause between messages. */
const warmAgent = new Agent({ keepAlive: true, keepAliveMsecs: 15_000, timeout: 50_000, maxFreeSockets: 32, scheduling: "lifo" });

function pinnedFetch(current: URL, init: RequestInit, ip: string, timeoutMs: number, retried = false, anyCertificate = false): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers = new Headers(init.headers);
    headers.set("host", current.host);
    const raw: Record<string, string> = {};
    headers.forEach((value, key) => {
      raw[key] = value;
    });
    const req = httpsRequest(
      {
        // A connection without the certificate check is never kept for anyone else.
        ...(anyCertificate ? { agent: false as const, rejectUnauthorized: false } : { agent: warmAgent }),
        host: ip,
        family: ip.includes(":") ? 6 : 4,
        servername: current.hostname,
        port: Number(current.port) || 443,
        method: init.method || "GET",
        path: `${current.pathname}${current.search}`,
        headers: raw,
      },
      (incoming) => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(incoming.headers)) {
          if (typeof value === "string") responseHeaders.set(key, value);
          else if (Array.isArray(value)) value.forEach((item) => responseHeaders.append(key, item));
        }
        const status = incoming.statusCode || 0;
        const noBody = init.method?.toUpperCase() === "HEAD" || status === 204 || status === 205 || status === 304;
        if (noBody) incoming.resume();
        try {
          const body = noBody ? null : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
          resolve(new Response(body, { status, headers: responseHeaders }));
        } catch (error) {
          incoming.destroy();
          reject(error);
        }
      },
    );
    const fail = (error: NodeJS.ErrnoException) => {
      // The server closed an idle connection just as it was picked: nothing was processed.
      if (!retried && req.reusedSocket && error.code === "ECONNRESET" && !init.signal?.aborted && !(init.body instanceof ReadableStream)) {
        resolve(pinnedFetch(current, init, ip, timeoutMs, true, anyCertificate));
      } else reject(error);
    };
    init.signal?.addEventListener("abort", () => {
      const reason: unknown = init.signal?.reason;
      if (reason instanceof Error && reason.name === "TimeoutError") return req.destroy(reason);
      const cancelled = new Error("aborted");
      cancelled.name = "AbortError";
      req.destroy(cancelled);
    }, { once: true });
    req.on("error", fail);
    req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout")));
    const body = init.body;
    if (typeof body === "string" || body instanceof Uint8Array) req.end(body);
    else req.end();
  });
}

const CERTIFICATE_CODES = /^(?:ERR_TLS_CERT_ALTNAME_INVALID|CERT_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_(?:VERIFY_LEAF_SIGNATURE|GET_ISSUER_CERT|GET_ISSUER_CERT_LOCALLY))$/;
export class CertificateError extends Error {
  host: string;
  constructor(host: string) { super(`Сертификат сайта ${host} не прошёл проверку`); this.host = host; }
}

const resolved = new Map<string, { until: number; addresses: string[] }>();

export async function lookupPublic(host: string, resolve: LookupFn = DEFAULT_LOOKUP): Promise<string[]> {
  const name = host.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (isBlockedHost(name)) throw new Error("Этот адрес недоступен");
  if (isIP(name)) return [name];
  // Only addresses that already passed the check are remembered, and briefly.
  const known = resolve === DEFAULT_LOOKUP ? resolved.get(name) : undefined;
  if (known && known.until > Date.now()) return [...known.addresses];
  let rows: { address: string; family: number }[] = [];
  try {
    rows = await resolve(name);
  } catch {
    throw new Error("Адрес не находится");
  }
  if (!rows.length || rows.some((row) => isBlockedIp(row.address))) throw new Error("Этот адрес недоступен");
  const addresses = rows.map((row) => row.address);
  if (resolve === DEFAULT_LOOKUP) {
    if (resolved.size >= 200) resolved.clear();
    resolved.set(name, { until: Date.now() + 30_000, addresses });
  }
  return [...addresses];
}

export async function publicFetch(
  raw: string,
  init: RequestInit = {},
  opts?: { hops?: number; allowHosts?: readonly string[]; timeoutMs?: number; ipv4Only?: boolean; /** Hosts whose bad certificate the person has accepted. The address checks stay. */ trustHosts?: readonly string[] },
): Promise<Response> {
  const hops = opts?.hops ?? 3;
  const timeoutMs = opts?.timeoutMs && opts.timeoutMs > 0 ? opts.timeoutMs : 60_000;
  let current = new URL(raw);
  for (let hop = 0; hop <= hops; hop += 1) {
    if (current.protocol !== "https:") throw new Error("Этот адрес недоступен");
    if (current.username || current.password) throw new Error("Этот адрес недоступен");
    if (opts?.allowHosts && !hostInList(current.hostname, opts.allowHosts)) throw new Error("Этот адрес недоступен");
    const addresses = await lookupPublic(current.hostname);
    const pinned = opts?.ipv4Only ? addresses.find((address) => isIP(address) === 4) : addresses[0];
    if (!pinned) throw new Error("Этот адрес недоступен");
    init.signal?.throwIfAborted();
    const host = current.hostname;
    const res = await pinnedFetch(current, init, pinned, timeoutMs, false, opts?.trustHosts?.includes(host) ?? false).catch((error: unknown) => {
      if (error instanceof Error && CERTIFICATE_CODES.test(String((error as NodeJS.ErrnoException).code ?? ""))) throw new CertificateError(host);
      throw error;
    });
    if (res.status < 300 || res.status >= 400 || hop === hops) return res;
    const next = res.headers.get("location");
    await res.body?.cancel().catch(() => undefined);
    if (!next) throw new Error("Слишком много переходов по ссылке");
    current = new URL(next, current);
  }
  throw new Error("Слишком много переходов по ссылке");
}

