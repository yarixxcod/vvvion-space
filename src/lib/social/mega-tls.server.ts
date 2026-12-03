import { createHash, timingSafeEqual, X509Certificate } from "node:crypto";
import { request as httpRequest } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { checkServerIdentity } from "node:tls";
import { lookupPublic } from "../security/net-guard.ts";

export type MegaTls = {
  tlsMode: "none" | "pinned" | "letsencrypt";
  agentVersion: number;
  domain: string | null;
  certPem: string | null;
  fingerprint: string | null;
};

export const CERT_ERROR = "Сертификат узла изменился или истёк";

export function certificateInfo(pem: string) {
  const cert = new X509Certificate(pem);
  return {
    fingerprint: createHash("sha256").update(cert.raw).digest("hex"),
    expires: new Date(cert.validTo).toISOString(),
  };
}

export function matchesCertificate(raw: Buffer, fingerprint: string | null): boolean {
  return Boolean(fingerprint && /^[a-f0-9]{64}$/.test(fingerprint) &&
    timingSafeEqual(createHash("sha256").update(raw).digest(), Buffer.from(fingerprint, "hex")));
}

export async function requestMegaAgent(
  link: MegaTls & { host: string; port: number },
  method: string,
  path: string,
  headers: Headers,
  signal: AbortSignal,
  body?: Uint8Array | ReadableStream<Uint8Array>,
): Promise<Response> {
  const [ip] = await lookupPublic(link.host);
  if (!ip) throw new Error("Адрес диска недоступен");
  const https = link.tlsMode !== "none";
  if (!https && link.agentVersion > 0) throw new Error("Для узла отсутствует настройка TLS");
  const name = link.tlsMode === "letsencrypt" ? link.domain : link.host;
  if (!name) throw new Error(CERT_ERROR);
  const pinned = link.tlsMode === "pinned";
  if (pinned && (!link.certPem || certificateInfo(link.certPem).fingerprint !== link.fingerprint)) {
    throw new Error(CERT_ERROR);
  }
  const agent = https ? new Agent({
    maxCachedSessions: 0,
    keepAlive: false,
    ...(pinned ? {
      ca: link.certPem!,
      checkServerIdentity: (_hostname, peer) => checkServerIdentity(name, peer) ||
        (matchesCertificate(peer.raw, link.fingerprint) ? undefined : new Error(CERT_ERROR)),
    } : {}),
  }) : false;
  return new Promise((resolve, reject) => {
    const request = (https ? httpsRequest : httpRequest)({
      host: ip,
      port: link.port,
      agent,
      method,
      path,
      headers: { ...Object.fromEntries(headers), host: `${name}:${link.port}` },
      signal,
      ...(https && !isIP(name) ? { servername: name } : {}),
    }, (incoming) => {
      const result = new Headers();
      for (const [header, value] of Object.entries(incoming.headers)) {
        if (Array.isArray(value)) value.forEach((item) => result.append(header, item));
        else if (value !== undefined) result.set(header, value);
      }
      const status = incoming.statusCode || 502;
      const hasBody = method !== "HEAD" && status !== 204 && status !== 304;
      if (!hasBody) incoming.resume();
      resolve(new Response(hasBody ? Readable.toWeb(incoming) as ReadableStream<Uint8Array> : null, { status, headers: result }));
    });
    request.once("error", (error: NodeJS.ErrnoException) => {
      if (https && (error.message === CERT_ERROR || /CERT|SELF_SIGNED|ISSUER|VERIFY_LEAF/.test(error.code || ""))) {
        reject(new Error(CERT_ERROR));
      } else {
        reject(error);
      }
    });
    if (body && !(body instanceof Uint8Array)) {
      void pipeline(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]), request).catch(reject);
    } else {
      request.end(body);
    }
  });
}
