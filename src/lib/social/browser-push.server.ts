import { createECDH } from "node:crypto";
import webPush from "web-push";
import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { browserPushKey, chromePushEndpoint } from "@/lib/social/browser-push-policy";
import { clipText, pushTtl, type PushKind } from "@/lib/social/push-policy";

export function browserVapid() {
  const publicKey = browserPushKey(process.env.WEB_PUSH_PUBLIC_KEY?.trim(), 65);
  const privateKey = browserPushKey(process.env.WEB_PUSH_PRIVATE_KEY?.trim(), 32);
  const subject = process.env.WEB_PUSH_CONTACT?.trim();
  if (!publicKey || !privateKey || !subject || !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)) return null;
  try {
    const key = createECDH("prime256v1");
    key.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (key.getPublicKey().toString("base64url") !== publicKey) return null;
  } catch {
    return null;
  }
  return { publicKey, privateKey, subject };
}

export async function browserPushSession(request: Request) {
  return auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
}

export async function getBrowserPushStatus(endpoint: string, userId: string, sessionId: string) {
  const sql = await getSql();
  const [row] = await sql<{ endpoint: string }>`
    select endpoint from browser_push_subscriptions
    where endpoint = ${endpoint} and user_id = ${userId} and session_id = ${sessionId}
  `;
  return !!row;
}

export async function setBrowserPushSubscription(endpoint: string, userId: string, sessionId: string, p256dh: string, authKey: string) {
  const rawKey = Buffer.from(p256dh, "base64url");
  if (rawKey[0] !== 4) return false;
  try {
    // Compute against an ephemeral key to reject invalid points before saving.
    const key = createECDH("prime256v1");
    key.generateKeys();
    key.computeSecret(rawKey);
  } catch {
    return false;
  }
  const sql = await getSql();
  await sql`
    insert into browser_push_subscriptions(endpoint, user_id, session_id, p256dh, auth_key)
    select ${endpoint}, ${userId}, id, ${p256dh}, ${authKey}
    from "session" where id = ${sessionId} and "userId" = ${userId} and "expiresAt" > now()
    on conflict (endpoint) do update set
      user_id = excluded.user_id, session_id = excluded.session_id,
      p256dh = excluded.p256dh, auth_key = excluded.auth_key, last_seen_at = now()
  `;
  // Bound fanout and storage, while keeping the 10 most recently enabled devices.
  await sql`
    delete from browser_push_subscriptions where user_id = ${userId}
    and endpoint not in (
      select endpoint from browser_push_subscriptions where user_id = ${userId}
      order by last_seen_at desc, endpoint limit 10
    )
  `;
  return getBrowserPushStatus(endpoint, userId, sessionId);
}

export async function removeBrowserPushSubscription(endpoint: string, userId: string, sessionId: string) {
  const sql = await getSql();
  await sql`
    delete from browser_push_subscriptions where endpoint = ${endpoint}
    and user_id = ${userId} and session_id = ${sessionId}
  `;
}

const bodyByKind: Record<PushKind, string> = {
  messages: "Новое сообщение", ai: "Обновление в чате с ИИ", subs: "Обновление подписки",
  money: "Обновление в кошельке", calendar: "Напоминание календаря", system: "Новости VVVion", security: "Оповещение безопасности",
};
type Row = { endpoint: string; p256dh: string; auth_key: string; session_id: string };

async function deliver(row: Row, userId: string, payload: string, ttl: number, vapidDetails: NonNullable<ReturnType<typeof browserVapid>>) {
  if (!chromePushEndpoint(row.endpoint)) return false;
  try {
    await webPush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth_key } },
      payload,
      { TTL: ttl, timeout: 8000, urgency: "high", vapidDetails, contentEncoding: "aes128gcm" },
    );
    return true;
  } catch (error) {
    const status = typeof error === "object" && error !== null && "statusCode" in error ? error.statusCode : null;
    if (status === 404 || status === 410) {
      await removeBrowserPushSubscription(row.endpoint, userId, row.session_id);
    } else {
      console.warn("browser push delivery failed", typeof status === "number" ? status : "network");
    }
    return false;
  }
}

/** The settings check goes the whole way through Google, not just through this page. */
export async function testBrowserPush(endpoint: string, userId: string, sessionId: string) {
  const vapidDetails = browserVapid();
  if (!vapidDetails) return false;
  const sql = await getSql();
  const [row] = await sql<Row>`
    select endpoint, p256dh, auth_key, session_id from browser_push_subscriptions
    where endpoint = ${endpoint} and user_id = ${userId} and session_id = ${sessionId}
  `;
  return row ? deliver(row, userId, JSON.stringify({ title: "VVVion", body: "Уведомления работают", id: "test", url: "/" }), 60, vapidDetails) : false;
}

export async function sendBrowserPush(userId: string, kind: PushKind, notice: { id: string; url: string }, quiet = false) {
  const vapidDetails = browserVapid();
  if (!vapidDetails) return;
  const sql = await getSql();
  const rows = await sql<Row>`
    select b.endpoint, b.p256dh, b.auth_key, b.session_id
      from browser_push_subscriptions b
      join "session" s on s.id = b.session_id and s."userId" = b.user_id
      where b.user_id = ${userId} and s."expiresAt" > now()
      order by b.last_seen_at desc limit 10
  `;
  const payload = JSON.stringify({ title: "VVVion", body: bodyByKind[kind], id: clipText(notice.id, 120), url: notice.url, ...(quiet ? { quiet: true } : {}) });
  await Promise.all(rows.map((row) => deliver(row, userId, payload, Number.parseInt(pushTtl(kind), 10), vapidDetails)));
}
