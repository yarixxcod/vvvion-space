import { testBrowserPush, browserPushSession, browserVapid, getBrowserPushStatus, removeBrowserPushSubscription, setBrowserPushSubscription } from "@/lib/social/browser-push.server";
import { browserPushKey, chromePushEndpoint } from "@/lib/social/browser-push-policy";
import { signedMirrorOrigin } from "@/lib/mirror-identity.server";
import { assertSameSiteRequest, CrossSiteRequestError } from "@/lib/auth/isolation.server";
import {
  allowPush,
  getPushSettings,
  pushLimitKey,
  registerPushToken,
  runSubscriptionReminders,
  savePushSettings,
  touchPresence,
  unregisterPushToken,
  userIdFromRequest,
} from "@/lib/social/push.server";
import { mergePushSettings, validPushToken } from "@/lib/social/push-policy";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function guarded(): Response | null {
  try {
    assertSameSiteRequest();
    return null;
  } catch (err) {
    if (err instanceof CrossSiteRequestError) return json(403, { message: "Forbidden" });
    throw err;
  }
}

async function session(request: Request): Promise<string | Response> {
  const blocked = guarded();
  if (blocked) return blocked;
  const userId = await userIdFromRequest(request);
  if (!userId) return json(401, { message: "Нужен аккаунт" });
  return userId;
}

async function readJson(request: Request): Promise<Record<string, unknown> | Response> {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 16_000) return json(413, { message: "Слишком большой запрос" });
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { message: "Некорректный запрос" });
    return body as Record<string, unknown>;
  } catch {
    return json(400, { message: "Некорректный запрос" });
  }
}

export async function handlePushRegister(request: Request) {
  const userId = await session(request);
  if (userId instanceof Response) return userId;
  if (!allowPush(pushLimitKey(request, userId, "register"), 20)) return json(429, { message: "Слишком много запросов" });
  const body = await readJson(request);
  if (body instanceof Response) return body;
  if (body.platform !== "android") return json(400, { message: "Некорректный запрос" });
  if (!validPushToken(body.token)) return json(400, { message: "Некорректный запрос" });
  const version = typeof body.appVersion === "string" ? body.appVersion : "";
  await registerPushToken(userId, body.token, version);
  return json(200, { ok: true });
}

export async function handlePushUnregister(request: Request) {
  const userId = await session(request);
  if (userId instanceof Response) return userId;
  if (!allowPush(pushLimitKey(request, userId, "unregister"), 20)) return json(429, { message: "Слишком много запросов" });
  const body = await readJson(request);
  if (body instanceof Response) return body;
  if (!validPushToken(body.token)) return json(400, { message: "Некорректный запрос" });
  await unregisterPushToken(userId, body.token);
  return json(200, { ok: true });
}

function browserSettings(request: Request) {
  return new URL(request.url).searchParams.get("channel") === "browser";
}

/** TLS ends at the reverse proxy, so the request seen here is plain http while the
 * browser sends an https Origin. The host must match exactly; https is always fine. */
function ownOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const mirror = signedMirrorOrigin();
  if (mirror) return origin === mirror;
  const { host, origin: seen } = new URL(request.url);
  return origin === seen || origin === `https://${host}`;
}

async function handleBrowserPush(request: Request) {
  const blocked = guarded();
  if (blocked) return blocked;
  if (request.method === "PUT" && !ownOrigin(request)) return json(403, { message: "Forbidden" });
  const active = await browserPushSession(request);
  const userId = active?.user?.id;
  const sessionId = active?.session?.id;
  if (!userId || !sessionId) return json(401, { message: "Нужен аккаунт" });
  if (!allowPush(`browser-settings:${userId}`, 90)) return json(429, { message: "Слишком много запросов" });
  const vapid = browserVapid();
  if (request.method === "GET") return json(200, { publicKey: vapid?.publicKey ?? null });
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return json(415, { message: "Expected JSON" });
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const endpoint = chromePushEndpoint(body.endpoint);
  if (!endpoint) return json(400, { message: "Неподдерживаемая служба уведомлений" });
  if (body.action === "status") return json(200, { enabled: Boolean(vapid && await getBrowserPushStatus(endpoint, userId, sessionId)) });
  if (body.action === "test") {
    if (!allowPush(`browser-test:${userId}`, 5)) return json(429, { message: "Слишком много запросов" });
    return json(200, { sent: await testBrowserPush(endpoint, userId, sessionId) });
  }
  if (body.action === "disable") {
    await removeBrowserPushSubscription(endpoint, userId, sessionId);
    return json(200, { enabled: false });
  }
  if (body.action !== "enable") return json(400, { message: "Некорректный запрос" });
  if (!vapid) return json(503, { message: "Уведомления браузера не настроены" });
  const p256dh = browserPushKey(body.p256dh, 65);
  const authKey = browserPushKey(body.auth, 16);
  if (!p256dh || !authKey) return json(400, { message: "Некорректный запрос" });
  return await setBrowserPushSubscription(endpoint, userId, sessionId, p256dh, authKey)
    ? json(200, { enabled: true })
    : json(400, { message: "Не удалось подключить уведомления" });
}

export async function handlePushSettingsGet(request: Request) {
  if (browserSettings(request)) return handleBrowserPush(request);
  const userId = await session(request);
  if (userId instanceof Response) return userId;
  if (!allowPush(pushLimitKey(request, userId, "settings"), 60)) return json(429, { message: "Слишком много запросов" });
  return json(200, await getPushSettings(userId));
}

export async function handlePushSettingsPut(request: Request) {
  if (browserSettings(request)) return handleBrowserPush(request);
  const userId = await session(request);
  if (userId instanceof Response) return userId;
  if (!allowPush(pushLimitKey(request, userId, "settings"), 60)) return json(429, { message: "Слишком много запросов" });
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const current = await getPushSettings(userId);
  const next = mergePushSettings(current, body);
  await savePushSettings(userId, next);
  return json(200, next);
}

export async function handlePushSeen(request: Request) {
  const userId = await session(request);
  if (userId instanceof Response) return userId;
  if (!allowPush(pushLimitKey(request, userId, "seen"), 120)) return json(429, { message: "Слишком много запросов" });
  await touchPresence(userId);
  return json(200, { ok: true });
}

export async function handlePushCron(request: Request) {
  const blocked = guarded();
  if (blocked) return blocked;
  const secret = process.env.CRON_SECRET?.trim() || process.env.PUSH_CRON_SECRET?.trim() || "";
  if (secret) {
    if (request.headers.get("authorization") !== `Bearer ${secret}`) return json(401, { message: "Unauthorized" });
  } else if (process.env.VERCEL) {
    return json(401, { message: "Unauthorized" });
  }
  if (!allowPush("cron", 4, 60_000)) return json(429, { message: "Слишком много запросов" });
  await runSubscriptionReminders();
  await import("@/lib/backup/jobs.server")
    .then((mod) => mod.withDb((db) => mod.pruneBackup(db)))
    .catch(() => undefined);
  await import("@/lib/social/tips.server")
    .then((mod) => mod.refreshTipsIfDue())
    .catch(() => undefined);
  await import("@/lib/calendar/http.server")
    .then((mod) => mod.runCalendarReminders())
    .catch(() => undefined);
  if (secret && process.env.TELEGRAM_DIGEST_ENABLED === "1") {
    await import("@/lib/social/telegram-digest.server")
      .then((mod) => mod.runTelegramDigest(new Date(), request.signal))
      .catch(() => undefined);
  }
  return json(200, { ok: true });
}
