import { isIP } from "node:net";
import { assertActive } from "@/lib/social/access";
import { ConnectIssueError, issueMobileConnectConfig, readMobileConnectStatus } from "@/lib/social/vpn";
import { mirrorContext } from "@/lib/mirror-identity.server";
import { MAIN_HOST, MAIN_ORIGIN } from "@/lib/site-hosts";
import { MobileFailure, mobileActor, mobileMutationAllowed, readMobileJson } from "./http.server";

const errorDetails = {
  subscription_missing: [403, "У аккаунта нет подписки Connect"],
  subscription_expired: [403, "Срок подписки Connect истёк"],
  subscription_blocked: [403, "Подписка Connect заблокирована"],
  quota_exhausted: [403, "Квота подписки Connect исчерпана"],
  server_unavailable: [404, "Сервер Connect недоступен"],
  config_unavailable: [409, "Конфигурация сервера Connect недоступна"],
  rate_limited: [429, "Слишком много запросов конфигурации"],
} as const;

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: {
    "cache-control": "private, no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  } });
}

function error(status: number, code: string, message: string) {
  return reply({ code, message }, status);
}

function trustedTlsProxy(request: Request) {
  // Srvx exposes the TCP peer independently of all forwarded headers.
  const incoming = request as Request & { runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } } };
  const normalize = (ip: string) => ip.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  const peer = normalize(incoming.runtime?.node?.req?.socket?.remoteAddress ?? "");
  if (peer === "127.0.0.1" || peer === "::1") return true;
  return Boolean(isIP(peer) && (process.env.CONNECT_TLS_PROXY_IPS ?? "").split(",")
    .map(normalize).some(ip => ip === peer));
}

function canonicalRequest(request: Request) {
  const url = new URL(request.url);
  if (url.host !== MAIN_HOST || mirrorContext.getStore()) return false;
  const { headers } = request;
  for (const name of headers.keys()) if (name.startsWith("x-vvvion-mirror-")) return false;
  for (const name of ["host", "x-forwarded-host"]) {
    const value = headers.get(name);
    if (value !== null && value !== MAIN_HOST) return false;
  }
  const proto = headers.get("x-forwarded-proto");
  if (proto !== null && proto !== "https") return false;
  if (url.origin !== MAIN_ORIGIN && !(url.protocol === "http:" && proto === "https" && trustedTlsProxy(request))) return false;
  const origin = headers.get("origin");
  if (origin !== null && origin !== MAIN_ORIGIN) return false;
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  const referer = headers.get("referer");
  if (referer !== null) {
    try { if (new URL(referer).origin !== MAIN_ORIGIN) return false; }
    catch { return false; }
  }
  return true;
}

async function connectRequest(request: Request, config: boolean) {
  // Check before touching credentials, the request body or the database.
  if (!canonicalRequest(request)) return error(403, "canonical_required", "Connect API доступен только на https://vvvion.space");
  if (new URL(request.url).search) return error(400, "bad_request", "Параметры URL для Connect не поддерживаются");
  if (config && !mobileMutationAllowed(request))
    return error(403, "invalid_origin", "Запрос не с доверенного адреса приложения");
  try {
    const actor = await mobileActor(request);
    if (!actor) return error(401, "unauthorized", "Войдите в VVVion");
    await assertActive(actor.id);
    if (!config) return reply(await readMobileConnectStatus(actor.id));
    const body = await readMobileJson(request);
    const { serverId } = body;
    if (Object.keys(body).length !== 1 || typeof serverId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(serverId))
      return error(400, "bad_request", "Передайте только serverId из списка серверов");
    // This POST must reauthorize on every request. The regular mobilePost
    // helper persists response bodies for replay and is unsuitable for secrets.
    return reply(await issueMobileConnectConfig(actor.id, serverId));
  } catch (cause) {
    if (cause instanceof MobileFailure)
      return error(cause.status, "bad_request", cause.message);
    if (cause instanceof ConnectIssueError) {
      const [status, message] = errorDetails[cause.code];
      return error(status, cause.code, message);
    }
    if (cause instanceof Error && /заблокирован|временно ограничен/.test(cause.message))
      return error(403, "account_restricted", "Доступ к аккаунту ограничен");
    // Error messages and response bodies may contain network secrets.
    return error(503, "unavailable", "Connect временно недоступен");
  }
}

export const mobileConnectStatus = (request: Request) => connectRequest(request, false);
export const mobileConnectConfig = (request: Request) => connectRequest(request, true);
