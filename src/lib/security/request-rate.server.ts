import { isIP, SocketAddress } from "node:net";
import { mirrorContext } from "@/lib/mirror-identity.server";
import { checkChatRate } from "@/lib/ai/chat-rate.server";
import { authRatePolicy } from "./request-rate-policy";

function canonicalIp(raw: string) {
  const input = raw.trim().toLowerCase();
  if (input.includes("%") || !isIP(input)) return null;
  return new SocketAddress({ address: input, family: isIP(input) === 6 ? "ipv6" : "ipv4" }).address
    .replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
}

export function trustedRateIp(request: Request) {
  const source = mirrorContext.getStore();
  if (source) return canonicalIp(source.ip);
  // The Oracle container is loopback-published behind Caddy, which overwrites
  // this header. Never enable this mode on a directly reachable app port.
  if (process.env.ORACLE_GEOIP_DB) return canonicalIp(request.headers.get("x-vvvion-client-ip") ?? "");
  if (process.env.VERCEL === "1") return canonicalIp(request.headers.get("x-vercel-forwarded-for") ?? "");
  return null;
}

export function rateFailure(status: 429 | 503, seconds: number, message: string) {
  return Response.json({ code: status === 429 ? "TOO_MANY_REQUESTS" : "TEMPORARILY_UNAVAILABLE", message }, {
    status,
    headers: { "cache-control": "no-store", "retry-after": String(status === 429 ? seconds : 10) },
  });
}

export async function guardAuthRate(request: Request) {
  const { lane, limit } = authRatePolicy(request.url, request.method);
  const ip = trustedRateIp(request);
  // A deployment without trusted ingress uses a bounded shared fallback, not
  // an arbitrary caller-supplied address. Keep popular NATs usable.
  const result = await checkChatRate(`auth:${lane}:${ip ?? "shared"}`, ip ? limit : Math.min(1000, limit * 6));
  return result === 200 ? null : rateFailure(result, 600, result === 429 ? "Слишком много запросов. Попробуйте позже." : "Вход временно недоступен.");
}
