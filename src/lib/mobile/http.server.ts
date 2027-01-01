import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { auth, authConfigured } from "@/lib/auth/server";
import { gateIdentityEnabled } from "@/lib/auth/gate-identity.server";
import { getSql } from "@/lib/db";
import { assertActive } from "@/lib/social/access";
import { isBackendRequest, secureBackendTransport } from "./backend-host.ts";

export type MobileActor = { id: string; name?: string; image?: string | null; email?: string | null };
type Mode = "public" | "personal" | "optional";
type GetOptions = { cache?: string; timeoutMs?: number };
const PUBLIC = "public, max-age=30, stale-while-revalidate=300";
const VARY = "Cookie, Authorization, X-VVVion-App, Accept-Encoding";
const TEXT_LIMIT = 32_000;
const TOKEN = /^[A-Za-z0-9._:-]{8,128}$/;
const ORIGINS = new Set(["https://vvvion.space", "https://rus.vvvion.space", "https://www.vvvion.space"]);
const BY_ITSELF = /\/(?:notices|sync|crash|calls|apps\/widgets|connect\/\w+)$/;
let nextSweep = 0;

export class MobileFailure extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
export function mobileError(status: number, message: string): never { throw new MobileFailure(status, message); }

/** The headers the session verifier may see, or null when this request may not name an account at all. */
function accountHeaders(request: Request): Headers | null {
  if (!authConfigured && !gateIdentityEnabled()) return null;
  const headers = new Headers(request.headers);
  const authorization = headers.get("authorization");
  const backend = isBackendRequest(request);
  if (backend && (!secureBackendTransport(request) || authorization === null)) return null;
  if (authorization != null) {
    if (!/^Bearer [^\s,]{1,2048}$/i.test(authorization)) return null;
    // Better Auth's Bearer plugin sees only this credential: never fall back to
    // a cookie from another account after an invalid/stale bearer token.
    headers.delete("cookie");
  }
  if (backend) {
    // Only the existing session verifier uses canonical auth metadata. No
    // additional Better Auth Host/Origin, cookie scope, or login endpoint.
    headers.set("host", "vvvion.space");
    headers.set("x-forwarded-host", "vvvion.space");
    headers.set("x-forwarded-proto", "https");
    headers.delete("forwarded");
    headers.delete("x-grok-identity");
  }
  return headers;
}

export async function mobileSession(request: Request) {
  const headers = accountHeaders(request);
  if (!headers) return null;
  const session = await auth.api.getSession(isBackendRequest(request)
    ? { headers, query: { disableCookieCache: true, disableRefresh: true } }
    : { headers });
  return session ? { ...session, headers } : null;
}

export async function mobileActor(request: Request): Promise<MobileActor | null> {
  const session = await mobileSession(request);
  const user = session?.user;
  // What the phone asks by itself, with the app closed, is not a visit.
  if (user && !BY_ITSELF.test(new URL(request.url).pathname)) void import("@/lib/social/away.server").then((mod) => mod.markSeen(user.id)).catch(() => undefined);
  return user ? { id: user.id, name: user.name, image: user.image ?? null, email: user.email ?? null } : null;
}

function firstPartyOrigin(value: string) {
  try {
    const origin = new URL(value).origin;
    if (ORIGINS.has(origin)) return origin;
    if (process.env.BETTER_AUTH_URL && origin === new URL(process.env.BETTER_AUTH_URL).origin) return origin;
  } catch { /* malformed origin */ }
  return null;
}

export function mobileMutationAllowed(request: Request) {
  if (request.headers.get("x-vvvion-app") !== "1" || request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (origin != null && (!firstPartyOrigin(origin) || firstPartyOrigin(origin) !== origin)) return false;
  if (referer != null && (!firstPartyOrigin(referer) || (origin != null && firstPartyOrigin(referer) !== origin))) return false;
  return Boolean(origin || referer);
}

function statusCode(status: number) {
  return status === 401 ? "unauthorized" : status === 403 ? "forbidden" : status === 404 ? "not_found"
    : status === 429 ? "rate_limited" : status === 409 || status === 503 || status === 504 ? "busy"
    : status < 500 ? "bad_request" : "server";
}

function wantsGzip(header: string | null) {
  return (header ?? "").split(",").some(entry => {
    const [encoding, ...params] = entry.trim().split(";");
    return encoding.trim().toLowerCase() === "gzip" && !params.some(param => /^\s*q\s*=\s*0(?:\.0+)?\s*$/i.test(param));
  });
}
function matchesETag(value: string | null, etag: string) {
  return value?.split(",").some(item => item.trim() === "*" || item.trim().replace(/^W\//, "") === etag.replace(/^W\//, "")) ?? false;
}

export function mobileJson(request: Request, body: unknown, status = 200, mode: Mode = "personal", options: GetOptions = {}, started = Date.now()) {
  const serialized = JSON.stringify(body) ?? "null";
  const headers = new Headers({
    "cache-control": status === 200 && mode === "public" ? options.cache ?? PUBLIC : "private, no-store",
    vary: VARY,
    "x-content-type-options": "nosniff",
    "x-vvvion-ms": String(Math.max(0, Date.now() - started)),
  });
  const readable = status === 200 && (request.method === "GET" || request.method === "HEAD");
  if (readable) {
    const etag = 'W/"' + createHash("sha256").update(serialized).digest("base64url") + '"';
    headers.set("etag", etag);
    if (matchesETag(request.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
  }
  headers.set("content-type", "application/json; charset=utf-8");
  const gzip = Buffer.byteLength(serialized) >= 512 && wantsGzip(request.headers.get("accept-encoding"));
  if (gzip) headers.set("content-encoding", "gzip");
  if (request.method === "HEAD") return new Response(null, { status, headers });
  return new Response(gzip ? new Uint8Array(gzipSync(serialized)) : serialized, { status, headers });
}
export function mobileErrorReply(request: Request, status: number, message: string) {
  return mobileJson(request, { code: statusCode(status), message }, status);
}
function reject(request: Request, error: unknown) {
  if (error instanceof MobileFailure) return mobileErrorReply(request, error.status, error.message);
  if (error && typeof error === "object" && ("status" in error) && error.status === 401) return mobileErrorReply(request, 401, "Нужен аккаунт");
  if (error instanceof Error && /^(?:Ваш аккаунт заблокирован|Аккаунт заблокирован|Аккаунт временно ограничен|Forbidden)$/.test(error.message)) return mobileErrorReply(request, 403, "Доступ ограничен");
  return mobileErrorReply(request, 500, "Не удалось выполнить запрос");
}

export async function mobileGet(
  request: Request, mode: Mode, action: (actor: MobileActor | null) => Promise<unknown> | unknown, options: GetOptions = {},
) {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const task = async () => {
      const actor = mode === "public" ? null : await mobileActor(request);
      if (mode === "personal" && !actor) mobileError(401, "Нужен аккаунт");
      if (actor) await assertActive(actor.id);
      return { data: await action(actor), mode: mode === "optional" ? actor ? "personal" : "public" : mode };
    };
    const timeout = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new MobileFailure(503, "Данные не готовы. Попробуйте ещё раз.")), options.timeoutMs ?? 1850);
    });
    const output = await Promise.race([task(), timeout]);
    if (output.data instanceof Response) {
      // Binary resource handlers set their own MIME and image ETag. Keep the
      // account cache policy even when converting GET to HEAD or returning 304.
      const reply = output.data;
      const headers = new Headers(reply.headers);
      headers.set("cache-control", "private, no-store");
      headers.set("vary", VARY);
      headers.set("x-content-type-options", "nosniff");
      headers.set("x-vvvion-ms", String(Math.max(0, Date.now() - started)));
      return new Response(request.method === "HEAD" ? null : reply.body, { status: reply.status, headers });
    }
    return mobileJson(request, output.data, 200, output.mode as Mode, options, started);
  } catch (error) { return reject(request, error); }
  finally { if (timer) clearTimeout(timer); }
}

export async function readMobileJson(request: Request, limit = TEXT_LIMIT) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) mobileError(400, "Ожидается JSON");
  if (Number(request.headers.get("content-length")) > limit) mobileError(413, "Слишком большой запрос");
  const reader = request.body?.getReader();
  if (!reader) mobileError(400, "Ожидается JSON");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > limit) mobileError(413, "Слишком большой запрос");
      chunks.push(next.value);
    }
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!input || typeof input !== "object" || Array.isArray(input)) mobileError(400, "Ожидается объект JSON");
    return input as Record<string, unknown>;
  } catch (error) {
    if (error instanceof MobileFailure) throw error;
    return mobileError(400, "Некорректный JSON");
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([key,val]) => [key, canonical(val)]));
}

export async function mobilePost(
  request: Request, scope: string, action: (actor: MobileActor, body: Record<string, unknown>) => Promise<unknown> | unknown,
  /** Only for requests that carry small pictures inside. */ limit?: number,
) {
  const started = Date.now();
  try {
    if (!mobileMutationAllowed(request)) mobileError(403, "Запрос не с доверенного адреса приложения");
    const actor = await mobileActor(request);
    if (!actor) mobileError(401, "Нужен аккаунт");
    await assertActive(actor.id);
    const key = request.headers.get("idempotency-key") || "";
    if (!TOKEN.test(key)) mobileError(400, "Нужен корректный Idempotency-Key");
    const body = await readMobileJson(request, limit);
    const hash = createHash("sha256").update(JSON.stringify(canonical(body))).digest("hex");
    const sql = await getSql();
    if (Date.now() >= nextSweep) {
      nextSweep = Date.now() + 60_000;
      void sql`delete from mobile_idempotency where ctid in (select ctid from mobile_idempotency where expires_at <= now() limit 500)`.catch(() => undefined);
    }
    await sql`delete from mobile_idempotency where actor_id = ${actor.id} and scope = ${scope} and idem_key = ${key} and expires_at <= now()`;
    const claim = await sql`
      insert into mobile_idempotency (actor_id, scope, idem_key, request_hash)
      values (${actor.id}, ${scope}, ${key}, ${hash})
      on conflict do nothing returning idem_key`;
    if (!claim.length) {
      const [old] = await sql<{ request_hash: string; outcome: unknown }>`
        select request_hash, outcome from mobile_idempotency
        where actor_id = ${actor.id} and scope = ${scope} and idem_key = ${key}`;
      if (!old || old.request_hash !== hash) mobileError(409, "Этот Idempotency-Key использован для другого запроса");
      if (old.outcome === null) mobileError(409, "Запрос уже выполняется или завершился без подтверждения");
      return mobileJson(request, old.outcome, 200, "personal", {}, started);
    }
    let outcome: unknown;
    try {
      outcome = await action(actor, body);
    } catch (error) {
      // Only a known validation rejection is safe to remove. Unknown failure
      // can happen after the business write; retain claim rather than repeat it.
      if (error instanceof MobileFailure && [400, 403, 404, 422, 429].includes(error.status)) {
        await sql`delete from mobile_idempotency where actor_id = ${actor.id} and scope = ${scope} and idem_key = ${key} and outcome is null`;
      }
      throw error;
    }
    await sql`update mobile_idempotency set outcome = ${JSON.stringify(outcome ?? {})}::jsonb
      where actor_id = ${actor.id} and scope = ${scope} and idem_key = ${key}`;
    return mobileJson(request, outcome, 200, "personal", {}, started);
  } catch (error) { return reject(request, error); }
}
