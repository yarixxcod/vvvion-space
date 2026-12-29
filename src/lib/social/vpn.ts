import { createServerFn,createServerOnlyFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { priceOf } from "@/lib/social/prices";
import {
  decodeConnectRoute,
  encodeConnectRoute,
  outboundLabel,
  routeFromAdmin,
  type ConnectRoute,
} from "@/lib/social/connect-route";
import {
  accessOf,
  appStep,
  joinUsage,
  quotaForPlan,
  canSwitchPlan,
  afterAgent,
  clientsToInstall,
  counterDelta,
  keyEmail,
  newHySecret,
  nextBaseline,
  openSlots,
  personalUri,
  pullLimit,
  sharedCredential,
  subscriptionInfo,
  syncState,
  usedBytes,
  type VpnUsage,
} from "@/lib/social/vpn-core";

export const VPN_PRICE = 2000;
export const VPN_DAYS = 30;
const TOKEN = /^[A-Za-z0-9_-]{20,80}$/;
const GIB = 1024 * 1024 * 1024;

export type VpnNode = {
  id: string;
  name: string;
  uri: string;
  enabled: boolean;
  country: string;
  city: string;
  protocol: string;
  host: string;
  reach: string;
  maintenance: boolean;
  agentEnrolled: boolean;
  lastCheck: string | null;
  lastError: string;
  loadNote: string;
  pingMs: number | null;
  clientCount: number | null;
  sharedCut: boolean;
  routeRev: number;
  routeAppliedRev: number;
  routeError: string;
  agentRev: number;
  route: ConnectRoute;
  outboundLabel: string;
  routeHasPrev: boolean;
};

export type VpnPlace = {
  name: string;
  country: string;
  city: string;
  reach: string;
  maintenance: boolean;
  personal: boolean;
  cut: boolean;
  pingMs: number | null;
  lastCheck: string | null;
};

export type VpnDevice = {
  id: string;
  name: string;
  token: string | null;
  revoked: boolean;
  createdAt: string;
  lastPull: string | null;
};

export type VpnShowcase = {
  balance: number;
  plans: (VpnPlanRow & { current: boolean; canSwitch: boolean; reason: string })[];
  trialAvailable: boolean;
  lastPull: string | null;
  trialDays: number;
  trialTraffic: number;
  trialReason: string;
  highUsage: boolean;
  outages: { nodeId: string; name: string; at: string; minutes: number }[];
  locations: string[];
  places: VpnPlace[];
  price: number;
  days: number;
  trafficBytes: number;
  usedBytes: number | null;
  uploadBytes: number | null;
  downloadBytes: number | null;
  verified: boolean;
  active: boolean;
  blocked: boolean;
  until: string | null;
  daysLeft: number;
  token: string | null;
  sharedNodes: number;
  enrolledNodes: number;
  autoRenew: boolean;
  devices: VpnDevice[];
  deviceCap: number;
  plan: string;
  quotaReset: string | null;
  usageDays: { day: string; upload: number; download: number }[];
  history: { id: string; amount: number; at: string }[];
};

export type VpnDesk = {
  nodes: VpnNode[];
  price: number;
  days: number;
  trafficBytes: number;
  activeLinks: number;
  nodeUpdateSubscriptions: number;
  totalLinks: number;
  pullsDay: number;
  plans: VpnPlanRow[];
  suspiciousGb: number;
  topUsage: { userId: string; email: string; bytes: number; devices: number; pulls: number }[];
  audit: { email: string; kind: string; note: string; at: string }[];
  events: { name: string; reach: string; at: string }[];
};

export type VpnPlanRow = {
  id: string;
  title: string;
  days: number;
  price: number;
  trafficBytes: number;
  deviceCap: number;
  enabled: boolean;
};

function nodeName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Нужно название");
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 32) throw new Error("Название — до 32 знаков");
  if (/[#\r\n]/.test(name)) throw new Error("В названии не нужна решётка");
  return name;
}

function nodeUri(value: unknown): string {
  if (typeof value !== "string") throw new Error("Нужна ссылка vless:// или hy2://");
  const uri = value.trim();
  if (!/^(vless|hy2|hysteria2):\/\/\S+$/i.test(uri) || uri.length > 4000) {
    throw new Error("Нужна одна ссылка vless:// или hy2://");
  }
  return uri;
}

function routeView(
  overlay: string,
  prev: string,
  rev: number,
  applied: number,
  error: string,
  agentRev: number,
): Pick<VpnNode, "routeRev" | "routeAppliedRev" | "routeError" | "agentRev" | "route" | "outboundLabel" | "routeHasPrev"> {
  let route = { block: [] as string[], proxy: [] as string[], outbound: "", final: "direct" as "direct" | "proxy" };
  let broken = "";
  try {
    route = decodeConnectRoute(overlay || "");
  } catch {
    broken = "Сохранённый фильтр не читается";
  }
  return {
    routeRev: Number(rev) || 0,
    routeAppliedRev: Number(applied) || 0,
    routeError: broken || error || "",
    agentRev: Number(agentRev) || 0,
    route: { block: route.block, proxy: route.proxy, outbound: "", final: route.final },
    outboundLabel: outboundLabel(route.outbound),
    routeHasPrev: Boolean(prev && prev !== (overlay || "")),
  };
}

function gbOf(value: unknown): number {
  const n = typeof value === "number" ? value : Number(typeof value === "string" ? value : NaN);
  if (!Number.isInteger(n) || n < 1 || n > 10000)
    throw new Error("Трафик — целое число гигабайт, от 1 до 10000");
  return n;
}

function emailOf(value: unknown): string {
  if (typeof value !== "string") throw new Error("Нужна почта");
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
    throw new Error("Почта не похожа на адрес");
  return email;
}

function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function trafficBytes(sql?: Sql): Promise<number> {
  const client = sql ?? await getSql();
  const rows = await client<{ traffic_bytes: string | number }>`
    select traffic_bytes from vpn_plan where id = 1
  `;
  const n = Number(rows[0]?.traffic_bytes ?? 100 * GIB);
  return Number.isFinite(n) && n > 0 ? n : 100 * GIB;
}

export async function planQuota(planId = "base", sql?: Sql): Promise<number> {
  const client = sql ?? await getSql();
  const rows = await client<{
    traffic_bytes: string | number;
  }>`select traffic_bytes from vpn_plans where id = ${planId}`;
  return quotaForPlan(planId, rows[0]?.traffic_bytes, await trafficBytes(client));
}
async function availablePlans() {
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    title: string;
    days: number;
    price: number;
    traffic_bytes: string | number;
    device_cap: number;
    enabled: boolean;
  }>`select * from vpn_plans order by price, id`;
  const legacy = await trafficBytes();
  const price = await priceOf("vpn", VPN_PRICE);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    days: Number(r.days),
    price: r.id === "base" ? price : Number(r.price),
    trafficBytes: quotaForPlan(r.id, r.traffic_bytes, legacy),
    deviceCap: Number(r.device_cap),
    enabled: r.enabled,
  }));
}

async function verified(userId: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql<{ ok: boolean | null }>`
    select "emailVerified" as ok from "user" where id = ${userId}
  `;
  return Boolean(rows[0]?.ok);
}

async function ipHash(request: Request): Promise<string> {
  const { createHash } = await import("node:crypto");
  const { clientAddress } = await import("../mirror-identity.server");
  const ip = clientAddress(request, "0");
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}


function protocolOf(uri: string, stored: string): "vless" | "hy2" {
  if (stored === "vless" || stored === "hy2") return stored;
  return /^hy2:|^hysteria2:/i.test(uri) ? "hy2" : "vless";
}

function freshSecret(protocol: "vless" | "hy2"): string {
  if (protocol === "vless") return crypto.randomUUID();
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return newHySecret(bytes);
}

async function audit(actorId: string | null, userId: string | null, kind: string, note: string) {
  const sql = await getSql();
  await sql`
    insert into vpn_audit (id, actor_id, user_id, kind, note)
    values (${crypto.randomUUID()}, ${actorId}, ${userId}, ${kind.slice(0, 40)}, ${note.slice(0, 160)})
  `;
}

async function findVpnPass(sql: Awaited<ReturnType<typeof getSql>>, token: string) {
  const passes = await sql<{
    user_id: string;
    until_ms: string | number;
    blocked_at: string | null;
    kind: string;
    device_id: string;
    plan_id: string;
  }>`
    select user_id, floor(extract(epoch from until_at))::bigint as until_ms, blocked_at::text as blocked_at, 'pass' as kind, '' as device_id, plan_id
    from vpn_passes where token = ${token}
    union all
    select d.user_id, floor(extract(epoch from p.until_at))::bigint, p.blocked_at::text, 'device', d.id, p.plan_id
    from vpn_devices d
    join vpn_passes p on p.user_id = d.user_id
    where d.token = ${token} and d.revoked_at is null
    limit 1
  `;
  return passes[0];
}

async function authorizeVpnToken(token: string, request?: Request) {
  if (!TOKEN.test(token)) return { status: 404 } as const;
  const sql = await getSql();
  const hash = request ? await ipHash(request) : null;
  if (hash) {
    const misses = await sql<{ n: number }>`
      select count(*)::int as n from vpn_miss where ip_hash = ${hash} and at > now() - interval '1 minute'
    `;
    if (pullLimit(Number(misses[0]?.n ?? 0)) === "limited") return { status: 429 } as const;
  }
  const pass = await findVpnPass(sql, token);
  if (!pass) {
    if (hash) await sql`insert into vpn_miss (id, ip_hash) values (${crypto.randomUUID()}, ${hash})`;
    return { status: 404 } as const;
  }
  return { status: 200, pass, sql } as const;
}

type PassAccess = { user_id: string; until_ms: string | number; blocked_at: string | null; plan_id: string };

async function readSubscriptionAccess(pass: PassAccess, sql?: Sql) {
  const expire = Number(pass.until_ms);
  const usage = await readUsage(pass.user_id, sql);
  const quota = await planQuota(pass.plan_id || "base", sql);
  const used = usedBytes(usage);
  const state = accessOf({
    found: true,
    untilMs: expire * 1000,
    now: Date.now(),
    blocked: Boolean(pass.blocked_at),
    used,
    quota,
  });
  return { expire, usage, used, quota, state };
}

async function readSubscriptionNodes(sql: Sql, selectedId?: string) {
  type SubscriptionNode = { id: string; name: string; uri: string; protocol: string; agent_enrolled: boolean };
  const available = `select id, name, uri, protocol, agent_enrolled
    from vpn_nodes where enabled = true and maintenance = false`;
  if (selectedId !== undefined) {
    return sql.query<SubscriptionNode>(available + " and id = $1 for share", [selectedId]);
  }
  return sql.query<SubscriptionNode>(available + " order by ping_ms asc nulls last, created_at asc");
}

type ConnectIssue = "subscription_missing" | "subscription_expired" | "subscription_blocked"
  | "quota_exhausted" | "server_unavailable" | "config_unavailable" | "rate_limited";

export class ConnectIssueError extends Error {
  constructor(readonly code: ConnectIssue) { super(code); }
}

async function readAccountConnectPass(sql: Sql, userId: string, lock = false) {
  const [pass] = await sql.query<PassAccess>(
    `select user_id, extract(epoch from until_at)::text as until_ms, blocked_at::text as blocked_at, plan_id
     from vpn_passes where user_id = $1${lock ? " for update" : ""}`,
    [userId],
  );
  if (!pass) return null;
  return { pass, ...await readSubscriptionAccess(pass, sql) };
}

export const readMobileConnectStatus = createServerOnlyFn(async (userId: string) => {
  const sql = await getSql();
  const account = await readAccountConnectPass(sql, userId);
  if (!account) return { status: "missing", plan: null, expiresAt: null, quota: null, servers: [] };
  const planId = account.pass.plan_id || "base";
  const [plan] = await sql<{ title: string }>`select title from vpn_plans where id = ${planId}`;
  const nodes = account.state === "ok" ? await readSubscriptionNodes(sql) : [];
  return {
    status: account.state === "ok" ? "active" : account.state,
    plan: { id: planId, title: plan?.title ?? planId },
    expiresAt: new Date(account.expire * 1000).toISOString(),
    quota: {
      limitBytes: account.quota,
      usedBytes: account.used,
      remainingBytes: account.used === null ? null : Math.max(0, account.quota - account.used),
    },
    servers: nodes.map(({ id, name, protocol, uri }) => ({ id, name, protocol: protocolOf(uri, protocol) })),
  };
});

export const issueMobileConnectConfig = createServerOnlyFn(async (userId: string, serverId: string) =>
  withTransaction(async sql => {
    const account = await readAccountConnectPass(sql, userId, true);
    if (!account || account.state === "missing") throw new ConnectIssueError("subscription_missing");
    if (account.state === "expired") throw new ConnectIssueError("subscription_expired");
    if (account.state === "blocked") throw new ConnectIssueError("subscription_blocked");
    if (account.state === "quota") throw new ConnectIssueError("quota_exhausted");

    // The current subscription offers the global enabled, non-maintenance
    // catalog. Only the selected member is locked and used for this issue.
    const [node] = await readSubscriptionNodes(sql, serverId);
    if (!node) throw new ConnectIssueError("server_unavailable");
    const [pulls] = await sql<{ n: number }>`
      select count(*)::int as n from vpn_pulls where user_id = ${userId} and at > now() - interval '1 minute'
    `;
    if (pullLimit(Number(pulls?.n ?? 0)) === "limited") throw new ConnectIssueError("rate_limited");

    const protocol = protocolOf(node.uri, node.protocol);
    const slot = { userId, nodeId: node.id, deviceId: "", protocol };
    const secret = node.agent_enrolled ? (await ensureKeys([slot], sql)).get(slotId(slot)) : sharedCredential(node.uri)?.secret;
    const profile = secret ? personalUri(node.uri, secret, node.name, node.agent_enrolled) : null;
    const credential = profile ? sharedCredential(profile.uri) : null;
    if (!profile || credential?.protocol !== protocol || credential.secret !== secret)
      throw new ConnectIssueError("config_unavailable");
    if (account.expire * 1000 <= Date.now()) throw new ConnectIssueError("subscription_expired");
    await sql`insert into vpn_pulls (id, user_id) values (${crypto.randomUUID()}, ${userId})`;
    await sql`update vpn_passes set last_pull_at = now() where user_id = ${userId}`;

    return {
      serverId: node.id,
      format: "vvvion-subscription-base64",
      profileBase64: Buffer.from(`#profile-title: VVVION\n${profile.uri}`, "utf8").toString("base64"),
      subscriptionExpiresAt: new Date(account.expire * 1000).toISOString(),
      credentialExpiresAt: null,
      credentialScope: profile.shared ? "shared" : "account",
    };
  }),
);

export async function renderVpnAccount(token: string, request: Request): Promise<Response> {
  const headers = { "cache-control": "no-store", "referrer-policy": "no-referrer" };
  try {
    const authorization = await authorizeVpnToken(token, request);
    if (authorization.status !== 200) {
      const error = authorization.status === 404 ? "not_found" : "rate_limited";
      return Response.json({ error }, { status: authorization.status, headers });
    }
    const { pass, sql } = authorization;
    const { expire, quota, used, state } = await readSubscriptionAccess(pass);
    const nodes = state === "ok" ? await readSubscriptionNodes(sql) : [];
    return Response.json({
      version: 1,
      expire,
      total: quota,
      used,
      nodes: nodes.map(({ id, name, protocol, uri }) => ({
        id,
        name,
        protocol: protocolOf(uri, protocol),
        enabled: true,
      })),
    }, { headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}

export async function renderVpnSubscription(token: string, request?: Request): Promise<Response> {
  const headers = {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "profile-update-interval": "1",
    "profile-title": "VVVION",
    "profile-web-page-url": "https://vvvion.space",
    "support-url": "https://vvvion.space",
  };
  const method = request?.method === "HEAD" ? "HEAD" : "GET";
  const empty = (status: number) =>
    new Response(method === "HEAD" ? null : "not found", { status, headers });
  const authorization = await authorizeVpnToken(token, request);
  if (authorization.status !== 200) return empty(authorization.status);
  const { pass, sql } = authorization;
  const pulls = await sql<{ n: number }>`
    select count(*)::int as n from vpn_pulls where user_id = ${pass.user_id} and at > now() - interval '1 minute'
  `;
  if (pullLimit(Number(pulls[0]?.n ?? 0)) === "limited") {
    return new Response(method === "HEAD" ? null : "slow down", { status: 429, headers });
  }
  const { expire, usage, quota, state } = await readSubscriptionAccess(pass);
  const nodes = state === "ok" ? await readSubscriptionNodes(sql) : [];
  const info = subscriptionInfo(
    usage,
    quota,
    state === "ok" && Number.isFinite(expire) ? expire : 0,
  );
  const lines = [
    "#profile-title: VVVION",
    "#profile-update-interval: 1",
    `#subscription-userinfo: ${info}`,
  ];
  const slots: KeySlot[] = nodes.map((node) => ({
    userId: pass.user_id,
    nodeId: node.id,
    deviceId: pass.kind === "device" ? pass.device_id : "",
    protocol: protocolOf(node.uri, node.protocol),
  }));
  const secrets = await ensureKeys(slots);
  for (const node of nodes) {
    const protocol = protocolOf(node.uri, node.protocol);
    const slot = pass.kind === "device" ? pass.device_id : "";
    const secret = secrets.get(
      slotId({ userId: pass.user_id, nodeId: node.id, deviceId: slot, protocol }),
    )!;
    const built = personalUri(node.uri, secret, node.name, Boolean(node.agent_enrolled));
    if (built) lines.push(built.uri);
  }
  if (state !== "ok") {
    await sql`
      insert into vpn_sync (id, node_id, user_id, action, status, detail)
      select substr(md5(random()::text || id), 1, 32), id, ${pass.user_id}, 'revoke', 'pending', ${state}
      from vpn_nodes
      where agent_enrolled = true
        and not exists (
          select 1 from vpn_sync s
          where s.node_id = vpn_nodes.id and s.user_id = ${pass.user_id} and s.created_at > now() - interval '6 hours'
        )
    `;
  }
  const body = Buffer.from(lines.join("\n"), "utf8").toString("base64");
  await sql`insert into vpn_pulls (id, user_id) values (${crypto.randomUUID()}, ${pass.user_id})`;
  if (method === "GET" && state === "ok" && pass.kind === "device" && pass.device_id) {
    await sql`update vpn_devices set last_pull_at = now() where id = ${pass.device_id} and user_id = ${pass.user_id}`;
  }
  if (method === "GET" && state === "ok")
    await sql`update vpn_passes set last_pull_at = now() where user_id = ${pass.user_id}`;
  return new Response(method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      ...headers,
      "content-disposition": 'attachment; filename="vvvion"',
      "subscription-userinfo": info,
    },
  });
}

async function readUsage(userId: string, sql?: Sql): Promise<VpnUsage> {
  const client = sql ?? await getSql();
  type Row = { side: string; upload: string | number; download: string | number };
  const rows = await client<Row>`
    select 'server' as side, sum(greatest(upload_bytes - baseline_upload, 0))::bigint as upload, sum(greatest(download_bytes - baseline_download, 0))::bigint as download
    from vpn_counters where user_id = ${userId} having count(*) > 0
    union all
    select 'app', sum(greatest(upload_bytes - baseline_upload, 0))::bigint, sum(greatest(download_bytes - baseline_download, 0))::bigint
    from vpn_app_counters where user_id = ${userId} having count(*) > 0
  `;
  const side = (name: string) => { const row = rows.find((item) => item.side === name); return row ? { upload: Number(row.upload), download: Number(row.download) } : null; };
  return joinUsage(side("server"), side("app"));
}

/**
 * What an app has counted by itself: a total that only grows, for one installation. The same report twice changes nothing.
 * It never adds to what the servers count: whoever has seen more is believed.
 */
export const saveAppTraffic = createServerOnlyFn(async (userId: string, report: { source: string; upload: number; download: number }) =>
  withTransaction(async (sql) => {
    const [pass] = await sql<{ user_id: string }>`select user_id from vpn_passes where user_id = ${userId} for update`;
    if (!pass) return { saved: false, usedBytes: null as number | null };
    const [old] = await sql<{ upload: string; download: string }>`
      select upload_bytes::text as upload, download_bytes::text as download from vpn_app_counters where user_id = ${userId} and source = ${report.source}`;
    if (!old) {
      const [many] = await sql<{ n: number }>`select count(*)::int as n from vpn_app_counters where user_id = ${userId}`;
      if (Number(many?.n ?? 0) >= 20) await sql`
        delete from vpn_app_counters where user_id = ${userId} and source in (select source from vpn_app_counters where user_id = ${userId} order by reported_at limit 1)`;
    }
    const upload = appStep(old ? Number(old.upload) : 0, report.upload), download = appStep(old ? Number(old.download) : 0, report.download);
    await sql`
      insert into vpn_app_counters (user_id, source, upload_bytes, download_bytes)
      values (${userId}, ${report.source}, ${upload.total}, ${download.total})
      on conflict (user_id, source) do update set upload_bytes = excluded.upload_bytes, download_bytes = excluded.download_bytes, reported_at = now()`;
    if (upload.delta || download.delta) await sql`
      insert into vpn_app_days (user_id, day, upload_bytes, download_bytes) values (${userId}, current_date, ${upload.delta}, ${download.delta})
      on conflict (user_id, day) do update set upload_bytes = vpn_app_days.upload_bytes + excluded.upload_bytes, download_bytes = vpn_app_days.download_bytes + excluded.download_bytes`;
    return { saved: true, usedBytes: usedBytes(await readUsage(userId, sql)) };
  }));

type KeySlot = { userId: string; nodeId: string; deviceId: string; protocol: "vless" | "hy2" };
const slotId = (v: KeySlot) => JSON.stringify([v.userId, v.nodeId, v.deviceId]);
async function ensureKeys(slots: KeySlot[], sql?: Sql): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!slots.length) return result;
  const client = sql ?? await getSql();
  const wanted = [...new Map(slots.map((v) => [slotId(v), v])).values()];
  const payload = JSON.stringify(wanted);
  const read = () =>
    client.query<{ user_id: string; node_id: string; device_id: string; secret: string }>(
      `
    select k.user_id,k.node_id,k.device_id,k.secret from vpn_keys k
    join jsonb_to_recordset($1::jsonb) as w("userId" text,"nodeId" text,"deviceId" text)
    on k.user_id=w."userId" and k.node_id=w."nodeId" and k.device_id=w."deviceId"
    where k.revoked_at is null`,
      [payload],
    );
  for (const k of await read())
    result.set(
      slotId({ userId: k.user_id, nodeId: k.node_id, deviceId: k.device_id, protocol: "vless" }),
      k.secret,
    );
  const missing = wanted
    .filter((v) => !result.has(slotId(v)))
    .map((v) => ({ ...v, id: crypto.randomUUID(), secret: freshSecret(v.protocol) }));
  if (missing.length) {
    await client.query(
      `insert into vpn_keys(id,user_id,node_id,device_id,protocol,secret)
      select id,"userId","nodeId","deviceId",protocol,secret
      from jsonb_to_recordset($1::jsonb) as w(id text,"userId" text,"nodeId" text,"deviceId" text,protocol text,secret text)
      on conflict(user_id,node_id,device_id) do update
      set secret=case when vpn_keys.revoked_at is null then vpn_keys.secret else excluded.secret end,
          protocol=excluded.protocol,revoked_at=null`,
      [JSON.stringify(missing)],
    );
    // Re-read winners: concurrent pulls must receive the same persisted secrets.
    for (const k of await read())
      result.set(
        slotId({ userId: k.user_id, nodeId: k.node_id, deviceId: k.device_id, protocol: "vless" }),
        k.secret,
      );
  }
  return result;
}

async function planCap(planId: string): Promise<number> {
  const sql = await getSql();
  const rows = await sql<{
    device_cap: number;
  }>`select device_cap from vpn_plans where id = ${planId} limit 1`;
  const cap = Number(rows[0]?.device_cap ?? 3);
  return Number.isFinite(cap) && cap > 0 ? cap : 3;
}

export async function readShowcase(userId: string): Promise<VpnShowcase> {
  const sql = await getSql();
  const nodes = await sql<{
    name: string;
    country: string;
    city: string;
    reach: string;
    maintenance: boolean;
    agent_enrolled: boolean;
    shared_cut: boolean;
    ping_ms: number | null;
    last_check_at: string | null;
  }>`
    select name, country, city, reach, maintenance, agent_enrolled, shared_cut, ping_ms, last_check_at::text as last_check_at
    from vpn_nodes
    where enabled = true
    order by created_at asc
  `;
  const pass = await sql<{
    token: string;
    until_at: string | null;
    blocked_at: string | null;
    auto_renew: boolean;
    until_ms: string | number;
    plan_id: string;
    quota_reset_at: string | null;
    last_pull_at: string | null;
  }>`
    select token, until_at::text as until_at, blocked_at::text as blocked_at, auto_renew, plan_id,
           quota_reset_at::text as quota_reset_at, last_pull_at::text as last_pull_at,
           floor(extract(epoch from until_at) * 1000)::bigint as until_ms
    from vpn_passes
    where user_id = ${userId}
  `;
  const usage = await readUsage(userId);
  const devices = await sql<{
    id: string;
    name: string;
    token: string;
    revoked_at: string | null;
    created_at: string;
    last_pull_at: string | null;
  }>`
    select id, name, token, revoked_at::text as revoked_at, created_at::text as created_at, last_pull_at::text as last_pull_at
    from vpn_devices
    where user_id = ${userId}
    order by created_at asc
  `;
  const history = await sql<{ id: string; amount: number; at: string }>`
    select id, amount::int as amount, created_at::text as at
    from wallet_transfers
    where from_id = ${userId} and note = 'VPN'
    order by created_at desc
    limit 8
  `;
  const days = await sql<{ day: string; upload: string | number; download: string | number }>`
    with server as (
      select day, sum(upload_bytes) as upload, sum(download_bytes) as download from vpn_usage_days
      where user_id = ${userId} and day > current_date - 14 group by day
    ), app as (
      select day, upload_bytes as upload, download_bytes as download from vpn_app_days where user_id = ${userId} and day > current_date - 14
    )
    select coalesce(s.day, a.day)::text as day,
      (case when coalesce(a.upload + a.download, -1) > coalesce(s.upload + s.download, -1) then a.upload else s.upload end)::bigint as upload,
      (case when coalesce(a.upload + a.download, -1) > coalesce(s.upload + s.download, -1) then a.download else s.download end)::bigint as download
    from server s full join app a on a.day = s.day
    order by 1 desc
  `;
  const row = pass[0];
  const untilMs = Number(row?.until_ms ?? 0);
  const active = Boolean(row) && !row?.blocked_at && untilMs > Date.now();
  const plan = row?.plan_id || "base";
  const allPlans = await availablePlans();
  const purse = await sql<{
    balance: number;
  }>`select balance from wallets where user_id = ${userId}`;
  const currentPlan = allPlans.find((p) => p.id === plan);
  const trial = allPlans.find((p) => p.id === "trial");
  const claims = await sql`select user_id from vpn_trials where user_id=${userId}`;
  const isVerified = await verified(userId);
  const trialReason = !isVerified
    ? "email"
    : row || claims.length
      ? "used"
      : !trial?.enabled
        ? "disabled"
        : "";
  const outages = await sql<{ node_id: string; name: string; at: string; minutes: number }>`
    with events as (
      select e.node_id,e.reach,e.at,lead(e.at) over(partition by e.node_id order by e.at,e.id) as next_at
      from vpn_node_events e where e.at>now()-interval '7 days'
        or e.id in (select distinct on(node_id) id from vpn_node_events where at<=now()-interval '7 days' order by node_id,at desc,id desc)
    ) select e.node_id,n.name,greatest(e.at,now()-interval '7 days')::text as at,
      greatest(0,extract(epoch from(coalesce(e.next_at,now())-greatest(e.at,now()-interval '7 days')))/60)::float as minutes
      from events e join vpn_nodes n on n.id=e.node_id where n.enabled and e.reach='down' and coalesce(e.next_at,now())>now()-interval '7 days' order by e.at desc limit 50`;
  const high = await sql<{
    high: boolean;
  }>`select coalesce(sum(u.upload_bytes+u.download_bytes),0) > coalesce((select suspicious_gb from vpn_settings where id=1),30)::bigint*1073741824 as high from vpn_usage_days u where u.user_id=${userId} and day=current_date`;
  return {
    balance: Number(purse[0]?.balance ?? 0),
    plans: allPlans
      .filter((p) => p.enabled || (Boolean(row) && p.id === plan))
      .map((p) => ({
        ...p,
        current: Boolean(row) && p.id === plan,
        canSwitch: p.enabled && p.id !== "trial" && canSwitchPlan(plan, p.id, untilMs),
        reason: !p.enabled
          ? "disabled"
          : p.id === "trial"
            ? "trial"
            : canSwitchPlan(plan, p.id, untilMs)
              ? ""
              : "switch-window",
      })),
    trialAvailable: !trialReason,
    trialDays: trial?.days ?? 3,
    trialTraffic: trial?.trafficBytes ?? GIB,
    trialReason,
    highUsage: Boolean(high[0]?.high),
    outages: outages.map((e) => ({
      nodeId: e.node_id,
      name: e.name,
      at: e.at,
      minutes: Number(e.minutes),
    })),
    lastPull: row?.last_pull_at ?? null,
    locations: nodes.map((item) => item.name),
    places: nodes.map((item) => ({
      name: item.name,
      country: item.country || "",
      city: item.city || "",
      reach: item.agent_enrolled ? item.reach || "unknown" : "unknown",
      maintenance: Boolean(item.maintenance),
      personal: Boolean(item.agent_enrolled),
      cut: Boolean(item.shared_cut),
      pingMs: item.ping_ms == null ? null : Number(item.ping_ms),
      lastCheck: item.last_check_at,
    })),
    price: await priceOf("vpn", VPN_PRICE),
    days: currentPlan?.days ?? VPN_DAYS,
    trafficBytes: await planQuota(plan),
    usedBytes: usedBytes(usage),
    uploadBytes: usage?.upload ?? null,
    downloadBytes: usage?.download ?? null,
    verified: isVerified,
    active,
    blocked: Boolean(row?.blocked_at),
    until: row?.until_at ?? null,
    daysLeft: active ? Math.max(0, Math.ceil((untilMs - Date.now()) / 86_400_000)) : 0,
    token: active ? (row?.token ?? null) : null,
    sharedNodes: nodes.filter((item) => !item.agent_enrolled).length,
    enrolledNodes: nodes.filter((item) => item.agent_enrolled).length,
    autoRenew: Boolean(row?.auto_renew),
    devices: devices.map((item) => ({
      id: item.id,
      name: item.name,
      token: item.revoked_at ? null : item.token,
      revoked: Boolean(item.revoked_at),
      createdAt: item.created_at,
      lastPull: item.last_pull_at,
    })),
    deviceCap: await planCap(plan),
    plan,
    quotaReset: row?.quota_reset_at ?? null,
    usageDays: days.map((item) => ({
      day: item.day,
      upload: Number(item.upload),
      download: Number(item.download),
    })),
    history: history.map((item) => ({ id: item.id, amount: Number(item.amount), at: item.at })),
  };
}

async function readDesk(): Promise<VpnDesk> {
  const sql = await getSql();
  const nodes = await sql<{
    id: string;
    name: string;
    uri: string;
    enabled: boolean;
    country: string;
    city: string;
    protocol: string;
    host: string;
    reach: string;
    maintenance: boolean;
    agent_enrolled: boolean;
    last_check_at: string | null;
    last_error: string;
    load_note: string;
    ping_ms: number | null;
    client_count: number | null;
    shared_cut: boolean;
    route_overlay: string;
    route_prev: string;
    route_rev: number;
    route_applied_rev: number;
    route_error: string;
    agent_rev: number;
  }>`
    select id, name, uri, enabled, country, city, protocol, host, reach, maintenance, agent_enrolled,
           last_check_at::text as last_check_at, last_error, load_note, ping_ms, client_count, shared_cut,
           route_overlay, route_prev, route_rev, route_applied_rev, route_error, agent_rev
    from vpn_nodes
    order by created_at asc
  `;
  const plans = await availablePlans();
  const legacyTraffic = await trafficBytes();
  const baseQuota = quotaForPlan("base", null, legacyTraffic);
  const stats = await sql<{ active: number; eligible: number; total: number; pulls: number }>`
    with eligible_passes as (
      select user_id, plan_id
      from vpn_passes
      where until_at > now() and blocked_at is null
    ), usage as (
      select c.user_id,
        sum(greatest(c.upload_bytes - c.baseline_upload, 0)) +
        sum(greatest(c.download_bytes - c.baseline_download, 0)) as bytes
      from vpn_counters c join eligible_passes p on p.user_id = c.user_id
      group by c.user_id
    )
    select
      (select count(*) from eligible_passes p
       left join usage u on u.user_id = p.user_id
       left join vpn_plans plan on plan.id = p.plan_id
       where coalesce(u.bytes, 0) < case
         when p.plan_id <> 'base' and plan.traffic_bytes between 1 and 9007199254740991
         then plan.traffic_bytes
         else ${baseQuota}::bigint
       end)::int as eligible,
      (select count(*) from vpn_passes where until_at > now())::int as active,
      (select count(*) from vpn_passes)::int as total,
      (select count(*) from vpn_pulls where at > now() - interval '24 hours')::int as pulls
  `;
  const top = await sql<{ userId: string; email: string; bytes: string; devices: number; pulls: number }>`
    select u.id as "userId",u.email,coalesce(sum(d.upload_bytes+d.download_bytes),0)::text bytes,
      (select count(*)::int from vpn_devices v where v.user_id=u.id and revoked_at is null) devices,
      (select count(*)::int from vpn_pulls p where p.user_id=u.id and at>now()-interval '3 days') pulls
    from "user" u join vpn_usage_days d on d.user_id=u.id and day>=current_date-2
    group by u.id,u.email order by sum(d.upload_bytes+d.download_bytes) desc limit 20`;
  const logs = await sql<{
    email: string;
    kind: string;
    note: string;
    at: string;
  }>`select coalesce(u.email,'') email,a.kind,a.note,a.created_at::text at from vpn_audit a left join "user" u on u.id=a.user_id order by a.created_at desc limit 50`;
  const events = await sql<{
    name: string;
    reach: string;
    at: string;
  }>`select n.name,e.reach,e.at::text at from vpn_node_events e join vpn_nodes n on n.id=e.node_id order by e.at desc limit 50`;
  const settings = await sql<{
    suspicious_gb: number;
  }>`select suspicious_gb from vpn_settings where id=1`;
  return {
    suspiciousGb: Number(settings[0]?.suspicious_gb || 30),
    topUsage: top.map((r) => ({ ...r, bytes: Number(r.bytes) })),
    audit: logs,
    events,
    nodes: nodes.map((row) => ({
      id: row.id,
      name: row.name,
      uri: row.uri,
      enabled: Boolean(row.enabled),
      country: row.country || "",
      city: row.city || "",
      protocol: row.protocol || "",
      host: row.host || "",
      reach: row.agent_enrolled ? row.reach || "unknown" : "unknown",
      maintenance: Boolean(row.maintenance),
      agentEnrolled: Boolean(row.agent_enrolled),
      lastCheck: row.last_check_at,
      lastError: row.last_error || "",
      loadNote: row.load_note || "",
      pingMs: row.ping_ms == null ? null : Number(row.ping_ms),
      clientCount: row.client_count == null ? null : Number(row.client_count),
      sharedCut: Boolean(row.shared_cut),
      ...routeView(row.route_overlay, row.route_prev, row.route_rev, row.route_applied_rev, row.route_error, row.agent_rev),
    })),
    price: await priceOf("vpn", VPN_PRICE),
    days: VPN_DAYS,
    trafficBytes: legacyTraffic,
    nodeUpdateSubscriptions: Number(stats[0]?.eligible ?? 0),
    activeLinks: Number(stats[0]?.active ?? 0),
    totalLinks: Number(stats[0]?.total ?? 0),
    pullsDay: Number(stats[0]?.pulls ?? 0),
    plans,
  };
}

export const getVpnShowcase = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<VpnShowcase> => {
    await assertActive(context.userId);
    return readShowcase(context.userId);
  });

export async function purchaseVpn(
  userId: string,
  idem?: string,
  planId = "base",
): Promise<VpnShowcase> {
  if (!(await verified(userId)))
    throw new Error("Сначала подтвердите почту в профиле. Без этого подписку не купить.");
  const id = idem ? `vpn-${idem}` : `vpn-${crypto.randomUUID()}`;
  const plans = await availablePlans();
  const chosen = plans.find((p) => p.id === planId);
  let charged = false;
  await withTransaction(async (sql) => {
    await sql`insert into wallets(user_id,balance,last_grant_at) values(${userId},1000,now()) on conflict(user_id) do nothing`;
    // Serializes purchases and plan changes for this wallet. All money/pass changes remain one statement.
    await sql`select user_id from wallets where user_id=${userId} for update`;
    const prev = await sql<{
      from_id: string;
    }>`select from_id from wallet_transfers where id=${id}`;
    if (prev.length) {
      if (prev[0].from_id !== userId) throw new Error("Некорректный ключ покупки");
      const repair = chosen && chosen.id !== "trial" ? chosen : plans.find((p) => p.id === "base");
      if (repair)
        await sql`insert into vpn_passes(user_id,token,until_at,quota_reset_at,plan_id) values(${userId},${newToken()},now()+${repair.days}*interval '1 day',now(),${repair.id}) on conflict(user_id) do nothing`;
      return;
    }
    if (!chosen?.enabled || planId === "trial") throw new Error("Тариф недоступен для покупки");
    const current = await sql<{
      plan_id: string;
      until_at: string;
    }>`select plan_id,until_at::text from vpn_passes where user_id=${userId} for update`;
    if (current[0] && !canSwitchPlan(current[0].plan_id, planId, Date.parse(current[0].until_at)))
      throw new Error("Сменить тариф можно в последние 3 дня подписки или после её окончания");
    const done = await sql`
      with debit as (
        update wallets set balance=balance-${chosen.price}
        where user_id=${userId} and balance>=${chosen.price}
          and exists(select 1 from vpn_plans where id=${planId} and enabled=true and id<>'trial')
        returning user_id
      ), pass as (
        insert into vpn_passes(user_id,token,until_at,quota_reset_at,plan_id)
        select user_id,${newToken()},now()+${chosen.days}*interval '1 day',now(),${planId} from debit
        on conflict(user_id) do update set until_at=greatest(vpn_passes.until_at,now())+${chosen.days}*interval '1 day', updated_at=now(), blocked_at=null,quota_reset_at=now(),plan_id=excluded.plan_id
        returning user_id
      ), baseline as (
        update vpn_counters set baseline_upload=upload_bytes,baseline_download=download_bytes
        where user_id=${userId} and exists(select 1 from pass) returning user_id
      ), counted as (
        update vpn_app_counters set baseline_upload=upload_bytes,baseline_download=download_bytes
        where user_id=${userId} and exists(select 1 from pass) returning user_id
      )
      insert into wallet_transfers(id,from_id,to_id,amount,note)
      select ${id},${userId},null,${chosen.price},'VPN' where exists(select 1 from pass) returning id`;
    if (!done.length) throw new Error(`Нужно ${chosen.price} вублей`);
    charged = true;
  });
  if (charged && !idem?.startsWith("auto-"))
    void import("@/lib/social/push.server")
      .then((mod) =>
        mod.pushNotice(userId, "subs", {
          id: `shop:${id}`,
          title: "Connect",
          body: `Подписка Connect на ${chosen!.days} дней · ${chosen!.price} вублей`,
          url: "/c/services",
        }),
      )
      .catch(() => undefined);
  return readShowcase(userId);
}

export const buyVpn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const row =
      input && typeof input === "object" ? (input as { planId?: unknown; idem?: unknown }) : {};
    const planId = typeof row.planId === "string" ? row.planId : "base";
    if (!/^[a-z0-9_-]{1,32}$/.test(planId)) throw new Error("Тариф не найден");
    return {
      planId,
      idem: typeof row.idem === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(row.idem) ? row.idem : "",
    };
  })
  .handler(async ({ context, data }): Promise<VpnShowcase> => {
    await assertActive(context.userId);
    return purchaseVpn(
      context.userId,
      `${context.userId}-${data.idem || `tap-${Math.floor(Date.now() / 15000)}`}`,
      data.planId,
    );
  });

export const getVpnDesk = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    return readDesk();
  });

export const saveVpnNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object"
        ? (input as {
            id?: unknown;
            name?: unknown;
            uri?: unknown;
            country?: unknown;
            city?: unknown;
            host?: unknown;
            protocol?: unknown;
          })
        : {};
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : "";
    if (id && !/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new Error("Сервер не найден");
    const clip = (value: unknown, max: number) =>
      typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
    const protocol = clip(raw.protocol, 16);
    if (protocol && protocol !== "vless" && protocol !== "hy2")
      throw new Error("Протокол: vless или hy2");
    return {
      id,
      name: nodeName(raw.name),
      uri: nodeUri(raw.uri),
      country: clip(raw.country, 40),
      city: clip(raw.city, 40),
      host: clip(raw.host, 120),
      protocol,
    };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    if (data.id) {
      const prev = await sql<{
        protocol: string;
        uri: string;
      }>`select protocol, uri from vpn_nodes where id = ${data.id}`;
      const rows = await sql<{ id: string }>`
        update vpn_nodes
        set name = ${data.name}, uri = ${data.uri}, country = ${data.country}, city = ${data.city}, host = ${data.host}, protocol = ${data.protocol}
        where id = ${data.id}
        returning id
      `;
      if (!rows.length) throw new Error("Сервер не найден");
      const nextProtocol = data.protocol || protocolOf(data.uri, "");
      const prevProtocol = protocolOf(prev[0]?.uri || "", prev[0]?.protocol || "");
      if (prev.length && nextProtocol !== prevProtocol) {
        await sql`update vpn_keys set revoked_at = now() where node_id = ${data.id} and revoked_at is null`;
      }
    } else {
      await sql`
        insert into vpn_nodes (id, name, uri, country, city, host, protocol)
        values (${crypto.randomUUID()}, ${data.name}, ${data.uri}, ${data.country}, ${data.city}, ${data.host}, ${data.protocol})
      `;
    }
    return readDesk();
  });

export const renameVpnNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object"
        ? (input as { id?: unknown; name?: unknown; city?: unknown; country?: unknown })
        : {};
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(raw.id))
      throw new Error("Сервер не найден");
    const clip = (value: unknown, max: number) =>
      typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
    return { id: raw.id, name: nodeName(raw.name), city: clip(raw.city, 40), country: clip(raw.country, 40) };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{ id: string }>`
      update vpn_nodes set name = ${data.name}, city = ${data.city}, country = ${data.country}
      where id = ${data.id}
      returning id
    `;
    if (!rows.length) throw new Error("Сервер не найден");
    return readDesk();
  });

export const saveVpnRoute = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { id?: unknown }) : {};
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(raw.id))
      throw new Error("Сервер не найден");
    return { id: raw.id, input };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{ route_overlay: string; agent_enrolled: boolean }>`
      select route_overlay, agent_enrolled from vpn_nodes where id = ${data.id}
    `;
    const node = rows[0];
    if (!node) throw new Error("Сервер не найден");
    if (!node.agent_enrolled) throw new Error("Конфиг меняется у сервера, где уже стоит агент");
    let current;
    try {
      current = decodeConnectRoute(node.route_overlay || "");
    } catch {
      throw new Error("Сохранённый фильтр повреждён. Сначала откатите его");
    }
    const next = routeFromAdmin(data.input, current.outbound);
    const encoded = encodeConnectRoute(next);
    if (encoded === (node.route_overlay || "")) return readDesk();
    await sql`
      update vpn_nodes
      set route_prev = ${node.route_overlay || ""}, route_overlay = ${encoded},
          route_rev = route_rev + 1, route_error = ''
      where id = ${data.id}
    `;
    await audit(context.userId, null, "route", data.id);
    return readDesk();
  });

export const rollbackVpnRoute = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(input))
      throw new Error("Сервер не найден");
    return input;
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{ route_overlay: string; route_prev: string; agent_enrolled: boolean }>`
      select route_overlay, route_prev, agent_enrolled from vpn_nodes where id = ${data}
    `;
    const node = rows[0];
    if (!node) throw new Error("Сервер не найден");
    if (!node.agent_enrolled) throw new Error("Конфиг меняется у сервера, где уже стоит агент");
    if (!(node.route_prev || "") && !(node.route_overlay || "")) throw new Error("Откатывать нечего");
    try {
      decodeConnectRoute(node.route_prev || "");
    } catch {
      throw new Error("Предыдущий фильтр повреждён");
    }
    await sql`
      update vpn_nodes
      set route_overlay = ${node.route_prev || ""}, route_prev = ${node.route_overlay || ""},
          route_rev = route_rev + 1, route_error = ''
      where id = ${data}
    `;
    await audit(context.userId, null, "route-rollback", data);
    return readDesk();
  });

export const setVpnNodeEnabled = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" ? (input as { id?: unknown; enabled?: unknown }) : {};
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(raw.id))
      throw new Error("Сервер не найден");
    if (typeof raw.enabled !== "boolean") throw new Error("Некорректное действие");
    return { id: raw.id, enabled: raw.enabled };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`update vpn_nodes set enabled = ${data.enabled} where id = ${data.id}`;
    return readDesk();
  });

export const removeVpnNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(input))
      throw new Error("Сервер не найден");
    return input;
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`delete from vpn_nodes where id = ${data}`;
    return readDesk();
  });

export const saveVpnTraffic = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) =>
    gbOf(input && typeof input === "object" ? (input as { gb?: unknown }).gb : input),
  )
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const bytes = data * GIB;
    await sql`
      insert into vpn_plan (id, traffic_bytes)
      values (1, ${bytes})
      on conflict (id) do update set traffic_bytes = ${bytes}
    `;
    await sql`update vpn_plans set traffic_bytes = ${bytes} where id = 'base'`;
    return readDesk();
  });

function daysOf(value: unknown): number {
  const n = typeof value === "number" ? value : Number(typeof value === "string" ? value : NaN);
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error("Срок — от 1 до 365 дней");
  return n;
}

function readVpnTarget(input: unknown) {
  const raw = input && typeof input === "object" ? (input as { email?: unknown; userId?: unknown }) : {};
  if (typeof raw.userId !== "string" || !raw.userId || raw.userId.length > 256)
    throw new Error("Заново выберите участника Connect");
  return { email: emailOf(raw.email), userId: raw.userId };
}

async function userByEmail(email: string, expectedUserId?: string): Promise<string> {
  const sql = await getSql();
  const users = await sql<{
    id: string;
  }>`select id from "user" where lower(email) = ${email} and (${expectedUserId ?? null}::text is null or id = ${expectedUserId ?? null}) limit 1`;
  const id = users[0]?.id;
  if (!id) throw new Error(expectedUserId ? "Участник изменился. Найдите его заново." : "Такой почты нет");
  return id;
}

/** Days of Connect from a promo code: the plan a person has stays theirs. */
export async function giftConnectDays(sql: Sql, userId: string, days: number) {
  await sql`
    insert into vpn_passes (user_id, token, until_at, plan_id, quota_reset_at)
    values (${userId}, ${newToken()}, now() + ${days} * interval '1 day', 'base', now())
    on conflict (user_id) do update
      set until_at = greatest(vpn_passes.until_at, now()) + ${days} * interval '1 day', updated_at = now()
  `;
}

async function extendPass(userId: string, days: number, plan: string) {
  const sql = await getSql();
  await sql`
    insert into vpn_passes (user_id, token, until_at, plan_id)
    values (${userId}, ${newToken()}, now() + (${String(days)} || ' days')::interval, ${plan})
    on conflict (user_id) do update
      set until_at = greatest(vpn_passes.until_at, now()) + (${String(days)} || ' days')::interval,
          plan_id = ${plan},
          blocked_at = null,
          updated_at = now()
  `;
}

export const grantVpn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) =>
    emailOf(input && typeof input === "object" ? (input as { email?: unknown }).email : input),
  )
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data);
    await extendPass(userId, 30, "base");
    await audit(context.userId, userId, "grant", "30");
    return readDesk();
  });

export const setVpnMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" ? (input as { id?: unknown; maintenance?: unknown }) : {};
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(raw.id))
      throw new Error("Сервер не найден");
    if (typeof raw.maintenance !== "boolean") throw new Error("Некорректное действие");
    return { id: raw.id, maintenance: raw.maintenance };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`update vpn_nodes set maintenance = ${data.maintenance} where id = ${data.id}`;
    await audit(context.userId, null, "maintenance", data.id);
    return readDesk();
  });

export type VpnPerson = {
  userId: string;
  hasPass: boolean;
  email: string;
  active: boolean;
  blocked: boolean;
  until: string | null;
  plan: string;
  usedBytes: number | null;
  devices: number;
  autoRenew: boolean;
  audit: { kind: string; note: string; at: string }[];
};

async function personOf(userId: string): Promise<VpnPerson> {
  const sql = await getSql();
  const users = await sql<{ email: string }>`select email from "user" where id = ${userId}`;
  const pass = await sql<{
    until_at: string | null;
    blocked_at: string | null;
    plan_id: string;
    auto_renew: boolean;
    until_ms: string | number;
  }>`
    select until_at::text as until_at, blocked_at::text as blocked_at, plan_id, auto_renew,
           floor(extract(epoch from until_at) * 1000)::bigint as until_ms
    from vpn_passes where user_id = ${userId}
  `;
  const devices = await sql<{
    n: number;
  }>`select count(*)::int as n from vpn_devices where user_id = ${userId} and revoked_at is null`;
  const auditRows = await sql<{ kind: string; note: string; at: string }>`
    select kind, note, created_at::text as at from vpn_audit where user_id = ${userId} order by created_at desc limit 8
  `;
  const row = pass[0];
  if (!users[0]) throw new Error("Участник не найден");
  return {
    userId,
    hasPass: Boolean(row),
    email: users[0].email,
    active: Boolean(row) && !row?.blocked_at && Number(row?.until_ms ?? 0) > Date.now(),
    blocked: Boolean(row?.blocked_at),
    until: row?.until_at ?? null,
    plan: row?.plan_id || "base",
    usedBytes: usedBytes(await readUsage(userId)),
    devices: Number(devices[0]?.n ?? 0),
    autoRenew: Boolean(row?.auto_renew),
    audit: auditRows.map((item) => ({ kind: item.kind, note: item.note, at: item.at })),
  };
}

export const findVpnUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) =>
    emailOf(input && typeof input === "object" ? (input as { email?: unknown }).email : input),
  )
  .handler(async ({ context, data }): Promise<VpnPerson> => {
    await assertAdmin(context.userId);
    return personOf(await userByEmail(data));
  });

export const grantVpnDays = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" ? (input as { email?: unknown; days?: unknown }) : {};
    return { ...readVpnTarget(input), days: daysOf(raw.days) };
  })
  .handler(async ({ context, data }): Promise<VpnPerson> => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data.email, data.userId);
    await extendPass(userId, data.days, "base");
    await audit(context.userId, userId, "grant", String(data.days));
    return personOf(userId);
  });

export const grantVpnTrial = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(readVpnTarget)
  .handler(async ({ context, data }): Promise<VpnPerson> => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data.email, data.userId);
    await extendPass(userId, 3, "trial");
    await audit(context.userId, userId, "trial", "3");
    return personOf(userId);
  });

export const setVpnBlocked = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" ? (input as { email?: unknown; blocked?: unknown }) : {};
    if (typeof raw.blocked !== "boolean") throw new Error("Некорректное действие");
    return { ...readVpnTarget(input), blocked: raw.blocked };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data.email, data.userId);
    const sql = await getSql();
    const updated = await sql<{ user_id: string }>`
      update vpn_passes set blocked_at = ${data.blocked ? new Date().toISOString() : null}, updated_at = now()
      where user_id = ${userId}
      returning user_id
    `;
    if (!updated.length) throw new Error("У участника нет подписки Connect");
    await audit(context.userId, userId, data.blocked ? "block" : "unblock", "");
    return personOf(userId);
  });

export const revokeVpnKeys = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(readVpnTarget)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data.email, data.userId);
    const sql = await getSql();
    await sql`update vpn_keys set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
    await sql`update vpn_devices set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
    await audit(context.userId, userId, "revoke-keys", "");
    return personOf(userId);
  });

export const resetVpnQuota = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(readVpnTarget)
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const userId = await userByEmail(data.email, data.userId);
    const sql = await getSql();
    await sql`update vpn_counters set baseline_upload = upload_bytes, baseline_download = download_bytes where user_id = ${userId}`;
    await sql`update vpn_app_counters set baseline_upload = upload_bytes, baseline_download = download_bytes where user_id = ${userId}`;
    await sql`delete from vpn_app_days where user_id = ${userId}`;
    await sql`update vpn_passes set quota_reset_at = now(), updated_at = now() where user_id = ${userId}`;
    await sql`delete from vpn_usage_days where user_id = ${userId}`;
    await audit(context.userId, userId, "reset-quota", "");
    return personOf(userId);
  });

export const rotateVpnToken = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(({ context }) => newConnectLink(context.userId));
export async function newConnectLink(userId: string): Promise<VpnShowcase> {
  await assertActive(userId);
  const sql = await getSql();
  const rows = await sql<{ token: string }>`
    update vpn_passes set token = ${newToken()}, updated_at = now()
    where user_id = ${userId}
    returning token
  `;
  if (!rows.length) throw new Error("Сначала оформите подписку");
  await audit(userId, userId, "rotate-token", "");
  return readShowcase(userId);
}

export const setVpnAutoRenew = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const on = input && typeof input === "object" ? (input as { on?: unknown }).on : input;
    if (typeof on !== "boolean") throw new Error("Некорректное действие");
    return on;
  })
  .handler(({ context, data }) => renewConnect(context.userId, data));
export async function renewConnect(userId: string, data: boolean): Promise<VpnShowcase> {
  await assertActive(userId);
  const sql = await getSql();
  const rows = await sql<{ user_id: string }>`
    update vpn_passes set auto_renew = ${data}, updated_at = now() where user_id = ${userId} and (plan_id <> 'trial' or ${data} = false) returning user_id
  `;
  if (!rows.length) throw new Error("Пробный тариф нельзя продлевать автоматически");
  return readShowcase(userId);
}

export const addVpnDevice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) =>
    nodeName(input && typeof input === "object" ? (input as { name?: unknown }).name : input),
  )
  .handler(({ context, data }) => addConnectDevice(context.userId, data));
export async function addConnectDevice(userId: string, data: string): Promise<VpnShowcase> {
  await assertActive(userId);
  await withTransaction(async (sql) => {
    const pass = await sql<{
      plan_id: string;
    }>`select plan_id from vpn_passes where user_id=${userId} and blocked_at is null and until_at>now() for update`;
    if (!pass.length) throw new Error("Нужна действующая подписка");
    const plans = await sql<{
      device_cap: number;
    }>`select device_cap from vpn_plans where id=${pass[0].plan_id}`;
    const cap = Number(plans[0]?.device_cap || 3);
    const count = await sql<{
      n: number;
    }>`select count(*)::int n from vpn_devices where user_id=${userId} and revoked_at is null`;
    if (Number(count[0]?.n || 0) >= cap)
      throw new Error(`Уже ${cap} устройств. Отзовите одно, чтобы добавить новое.`);
    await sql`insert into vpn_devices(id,user_id,name,token) values(${crypto.randomUUID()},${userId},${data},${newToken()})`;
  });
  return readShowcase(userId);
}

export const revokeVpnDevice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(input))
      throw new Error("Устройство не найдено");
    return input;
  })
  .handler(({ context, data }) => dropConnectDevice(context.userId, data));
export async function dropConnectDevice(userId: string, data: string): Promise<VpnShowcase> {
  await assertActive(userId);
  const sql = await getSql();
  await sql`update vpn_devices set revoked_at = now() where id = ${data} and user_id = ${userId} and revoked_at is null`;
  await sql`update vpn_keys set revoked_at = now() where user_id = ${userId} and device_id = ${data} and revoked_at is null`;
  return readShowcase(userId);
}

export const reissueVpnDevice = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(input))
      throw new Error("Устройство не найдено");
    return input;
  })
  .handler(({ context, data }) => newDeviceLink(context.userId, data));
export async function newDeviceLink(userId: string, data: string): Promise<VpnShowcase> {
  await assertActive(userId);
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    update vpn_devices set token = ${newToken()}
    where id = ${data} and user_id = ${userId} and revoked_at is null
    returning id
  `;
  if (!rows.length) throw new Error("Устройство не найдено");
  await sql`update vpn_keys set revoked_at = now() where user_id = ${userId} and device_id = ${data} and revoked_at is null`;
  await audit(userId, userId, "reissue-device", "");
  return readShowcase(userId);
}

export async function renewDueVpn(): Promise<number> {
  const sql = await getSql();
  const rows = await sql<{ user_id: string; plan_id: string }>`
    select user_id,plan_id from vpn_passes
    where auto_renew = true and blocked_at is null
      and until_at <= now() + interval '1 day' and until_at > now() - interval '1 day'
  `;
  const day = new Date().toISOString().slice(0, 10);
  let done = 0;
  for (const row of rows) {
    try {
      const plans = await availablePlans();
      const current = plans.find((p) => p.id === row.plan_id && p.enabled && p.id !== "trial");
      if (row.plan_id === "trial") continue;
      const chosen = current?.id || "base";
      await purchaseVpn(row.user_id, `auto-${row.user_id}-${day}`, chosen);
      if (!current) await audit(null, row.user_id, "renew-base-fallback", row.plan_id);
      const plan = plans.find((p) => p.id === chosen)!;
      const { pushVpnRenewal } = await import("@/lib/social/push.server");
      await pushVpnRenewal(row.user_id, day, true, plan.days, plan.price);
      done += 1;
    } catch (error) {
      if (error instanceof Error && /^Нужно /.test(error.message)) {
        const { pushVpnRenewal } = await import("@/lib/social/push.server");
        await pushVpnRenewal(row.user_id, day, false, 0, 0);
      } else {
        await audit(null, row.user_id, "renew-error", "purchase_failed");
      }
    }
  }
  return done;
}

export const handleVpnAgent=createServerOnlyFn(async (request: Request): Promise<Response> => {
  const {connectTokenReady,verifyConnectToken}=await import("./connect-token.server");
  const deny = (status: number, message: string) =>
    Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  if (!connectTokenReady()) return deny(503, "Агент не настроен");
  if(!request.headers.get("authorization")) return deny(401,"Нет доступа");
  let body: Record<string, unknown> = {};
  try {
    const text=await request.text();if(text.length>1000000)return deny(413,"Слишком большой отчёт");
    const parsed=JSON.parse(text);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return deny(400,"Некорректный JSON");
    body = parsed as Record<string, unknown>;
  } catch {
    return deny(400, "Некорректный JSON");
  }
  const nodeId = typeof body.nodeId === "string" ? body.nodeId.trim() : "";
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(nodeId)) return deny(404, "Сервер не найден");
  if (!verifyConnectToken(request.headers.get("authorization"),nodeId)) return deny(401,"Нет доступа");
  const sql = await getSql();
  const nodes = await sql<{
    id: string;
    name: string;
    protocol: string;
    uri: string;
    agent_enrolled: boolean;
    shared_cut: boolean;
    reach: string;
    route_overlay: string;
    route_rev: number;
  }>`
    select id, name, protocol, uri, agent_enrolled, shared_cut, reach, route_overlay, route_rev from vpn_nodes where id = ${nodeId} limit 1
  `;
  const node = nodes[0];
  if (!node) return deny(404, "Сервер не найден");
  const quiet = { headers: { "cache-control": "no-store" } };
  if (body.op === "installation") {
    const phase=typeof body.phase==="string"?body.phase.slice(0,80):"Установка";
    await sql`update vpn_nodes set load_note=${phase},last_check_at=now() where id=${nodeId} and uri like 'connect-pending:%'`;
    return Response.json({ok:true},quiet);
  }
  if (body.op === "provisioned") {
    if(!node.agent_enrolled)return deny(409,"Сначала примените клиентов");
    const uri=nodeUri(body.uri);
    const info=await sql<{host:string;protocol:string}>`select host,protocol from vpn_nodes where id=${nodeId}`;
    const host=info[0]?.host||"";
    if (!uri.startsWith((info[0]?.protocol||"")+"://{secret}@"+(host.includes(":")?"["+host+"]":host)+":")) return deny(400,"Адрес сервера не совпал");
    await sql`update vpn_nodes set uri=${uri},enabled=true,maintenance=false,load_note='sing-box · синхронизация активна',last_error='' where id=${nodeId} and uri like 'connect-pending:%'`;
    return Response.json({ok:true},quiet);
  }
  if (body.op === "enroll") {
    const mark = afterAgent({ wasEnrolled: Boolean(node.agent_enrolled), event: "seen" });
    await sql`update vpn_nodes set last_check_at = now() where id = ${nodeId}`;
    await audit(null, null, "seen", nodeId);
    return Response.json({ enrolled: mark.enrolled, seen: true }, quiet);
  }
  if (body.op === "pull") {
    const protocol = protocolOf(node.uri, node.protocol);
    const people = await sql<{ user_id: string; plan_id: string; used: string | null }>`
      select p.user_id,p.plan_id,u.used from vpn_passes p left join (
        select user_id,max(bytes)::text used from (
          select user_id,sum(greatest(upload_bytes-baseline_upload,0)+greatest(download_bytes-baseline_download,0)) bytes from vpn_counters group by user_id
          union all
          select user_id,sum(greatest(upload_bytes-baseline_upload,0)+greatest(download_bytes-baseline_download,0)) from vpn_app_counters group by user_id
        ) sides group by user_id
      ) u on u.user_id=p.user_id where p.blocked_at is null and p.until_at>now() order by p.user_id`;
    const devices = await sql<{
      id: string;
      user_id: string;
    }>`select d.id,d.user_id from vpn_devices d join vpn_passes p on p.user_id=d.user_id where d.revoked_at is null and p.blocked_at is null and p.until_at>now() order by d.created_at,d.id`;
    const plans = await sql<{
      id: string;
      traffic_bytes: string;
      device_cap: number;
    }>`select id,traffic_bytes,device_cap from vpn_plans`;
    const legacy = await trafficBytes();
    const slots: KeySlot[] = [],
      over: string[] = [];
    const devicesByUser = new Map<string, string[]>();
    for (const device of devices) {
      const list = devicesByUser.get(device.user_id) || [];
      list.push(device.id);
      devicesByUser.set(device.user_id, list);
    }
    for (const person of people) {
      const plan = plans.find((p) => p.id === person.plan_id);
      if (
        person.used !== null &&
        Number(person.used) >= quotaForPlan(person.plan_id, plan?.traffic_bytes, legacy)
      ) {
        over.push(person.user_id);
        continue;
      }
      for (const deviceId of openSlots(
        devicesByUser.get(person.user_id) || [],
        Number(plan?.device_cap || 3),
      ))
        slots.push({ userId: person.user_id, nodeId, deviceId, protocol });
    }
    if (over.length)
      await sql.query(
        `insert into vpn_sync(id,node_id,user_id,action,status,detail)
      select md5(random()::text||u),$1,u,'revoke','pending','quota' from unnest($2::text[]) u
      where not exists(select 1 from vpn_sync s where s.node_id=$1 and s.user_id=u and s.created_at>now()-interval '6 hours')`,
        [nodeId, over],
      );
    const secrets = await ensureKeys(slots);
    const users = slots.map((slot) => ({
      userId: slot.userId,
      deviceId: slot.deviceId,
      protocol,
      secret: secrets.get(slotId(slot))!,
      email: keyEmail(slot.userId, slot.deviceId),
    }));
    const shared = sharedCredential(node.uri);
    const install = clientsToInstall({
      secrets: users.map((item) => item.secret),
      dropShared: Boolean(node.shared_cut),
      shared: shared && shared.protocol === protocol ? shared.secret : null,
    });
    await sql`update vpn_nodes set last_check_at = now(), client_count = ${users.length} where id = ${nodeId}`;
    let route: { block: string[]; proxy: string[]; outbound: string; final: "direct" | "proxy" } = {
      block: [],
      proxy: [],
      outbound: "",
      final: "direct",
    };
    try {
      const decoded = decodeConnectRoute(node.route_overlay || "");
      route = { block: decoded.block, proxy: decoded.proxy, outbound: decoded.outbound, final: decoded.final };
    } catch {
      await sql`update vpn_nodes set route_error = 'Сохранённый фильтр не читается' where id = ${nodeId}`;
    }
    return Response.json(
      {
        enforced: Boolean(node.agent_enrolled) && Boolean(node.shared_cut),
        replaceManaged: true,
        dropShared: !install.sharedKept,
        shared: install.sharedKept ? (shared?.secret ?? null) : null,
        users,
        route: { rev: Number(node.route_rev) || 0, ...route },
      },
      quiet,
    );
  }
  if (body.op === "applied") {
    const mark = afterAgent({
      wasEnrolled: Boolean(node.agent_enrolled),
      event: body.ok === true ? "applied" : "apply-failed",
    });
    const error = typeof body.error === "string" ? body.error.trim().slice(0, 160) : "";
    const count = Number(body.clients);
    const status = syncState({ applyError: error, retryApplied: body.ok === true });
    await sql`
      update vpn_nodes
      set agent_enrolled = ${mark.enrolled},
          reach = ${mark.reach},
          last_error = ${error},
          last_check_at = now(),
          client_count = ${Number.isFinite(count) && count >= 0 ? Math.floor(count) : null}
      where id = ${nodeId}
    `;
    await sql`
      update vpn_sync set status = ${status}, detail = ${error}
      where node_id = ${nodeId} and status = 'pending'
    `;
    await audit(null, null, body.ok === true ? "applied" : "apply-failed", nodeId);
    const agentRev = Number(body.agentRev);
    const routeRev = Number(body.routeRev);
    if (Number.isInteger(agentRev) && agentRev > 0 && agentRev < 1000)
      await sql`update vpn_nodes set agent_rev = ${agentRev} where id = ${nodeId}`;
    if (body.ok === true && Number.isInteger(routeRev) && routeRev >= 0 && routeRev < 1000000)
      await sql`update vpn_nodes set route_applied_rev = ${routeRev}, route_error = '' where id = ${nodeId}`;
    else if (body.ok !== true && Number.isInteger(agentRev) && agentRev >= 2)
      await sql`
        update vpn_nodes set route_error = ${error || "Агент не применил конфиг"}
        where id = ${nodeId} and route_rev > route_applied_rev
      `;
    return Response.json({ enrolled: mark.enrolled, reach: mark.reach }, quiet);
  }
  if (body.op === "report") {
    const reported = body.reach === "up" || body.reach === "down" ? body.reach : "unknown";
    const mark = afterAgent({
      wasEnrolled: Boolean(node.agent_enrolled),
      event: reported === "down" ? "down" : reported === "up" ? "up" : "seen",
    });
    const note = typeof body.load === "string" ? body.load.trim().slice(0, 80) : "";
    const error = typeof body.error === "string" ? body.error.trim().slice(0, 160) : "";
    const ping = Number(body.pingMs);
    const pingMs = Number.isFinite(ping) && ping >= 0 && ping <= 60000 ? Math.floor(ping) : null;
    await withTransaction(async (tx) => {
      const previous = await tx<{
        reach: string;
      }>`select reach from vpn_nodes where id=${nodeId} for update`;
      await tx`update vpn_nodes set reach=${mark.reach},load_note=${note},last_error=${error},last_check_at=now(),ping_ms=${pingMs} where id=${nodeId}`;
      if (previous[0]?.reach !== mark.reach)
        await tx`insert into vpn_node_events(id,node_id,reach) values(${crypto.randomUUID()},${nodeId},${mark.reach})`;
    });
    if (reported === "down" && node.reach !== "down") {
      void import("@/lib/social/push.server")
        .then((mod) => mod.pushVpnNodeDown(nodeId, node.name))
        .catch(() => undefined);
    }
    const saved = Array.isArray(body.users);
    if (saved)
      await withTransaction(async (tx) => {
        // Serialise reports for one node so repeated/concurrent snapshots do not double count.
        await tx`select id from vpn_nodes where id=${nodeId} for update`;
        const clean = new Map<string, { userId: string; upload: number; download: number }>();
        for (const item of body.users as unknown[]) {
          if (!item || typeof item !== "object") continue;
          const r = item as { userId?: unknown; upload?: unknown; download?: unknown };
          const up = Number(r.upload),
            down = Number(r.download);
          if (
            typeof r.userId !== "string" ||
            !r.userId ||
            r.userId.length > 80 ||
            !Number.isSafeInteger(up) ||
            !Number.isSafeInteger(down) ||
            up < 0 ||
            down < 0
          )
            continue;
          clean.set(r.userId, { userId: r.userId, upload: up, download: down });
        }
        if (!clean.size) return;
        const previous = await tx.query<{
          user_id: string;
          upload_bytes: string | null;
          download_bytes: string | null;
          baseline_upload: string | null;
          baseline_download: string | null;
        }>(`select distinct k.user_id,c.upload_bytes,c.download_bytes,c.baseline_upload,c.baseline_download from vpn_keys k left join vpn_counters c on c.node_id=k.node_id and c.user_id=k.user_id where k.node_id=$1 and k.user_id=any($2::text[])`, [
          nodeId,
          [...clean.keys()],
        ]);
        const byUser = new Map(previous.map((v) => [v.user_id, v]));
        for(const userId of clean.keys())if(!byUser.has(userId))clean.delete(userId);
        if(!clean.size)return;
        const rows = [...clean.values()].map((r) => {
          const p = byUser.get(r.userId);
          return {
            ...r,
            baseUp: nextBaseline(
              p?.upload_bytes != null ? Number(p.upload_bytes) : null,
              p?.baseline_upload != null ? Number(p.baseline_upload) : null,
              r.upload,
            ),
            baseDown: nextBaseline(
              p?.download_bytes != null ? Number(p.download_bytes) : null,
              p?.baseline_download != null ? Number(p.baseline_download) : null,
              r.download,
            ),
            deltaUp: p?.upload_bytes != null ? counterDelta(Number(p.upload_bytes), r.upload) : 0,
            deltaDown: p?.download_bytes != null ? counterDelta(Number(p.download_bytes), r.download) : 0,
          };
        });
        await tx.query(
          `insert into vpn_counters(user_id,node_id,upload_bytes,download_bytes,baseline_upload,baseline_download,reported_at)
        select "userId",$2,upload,download,"baseUp","baseDown",now() from jsonb_to_recordset($1::jsonb)
        as r("userId" text,upload bigint,download bigint,"baseUp" bigint,"baseDown" bigint)
        on conflict(user_id,node_id) do update set upload_bytes=excluded.upload_bytes,download_bytes=excluded.download_bytes,baseline_upload=excluded.baseline_upload,baseline_download=excluded.baseline_download,reported_at=now()`,
          [JSON.stringify(rows), nodeId],
        );
        await tx.query(
          `insert into vpn_usage_days(user_id,node_id,day,upload_bytes,download_bytes)
        select "userId",$2,current_date,"deltaUp","deltaDown" from jsonb_to_recordset($1::jsonb)
        as r("userId" text,"deltaUp" bigint,"deltaDown" bigint) where "deltaUp">0 or "deltaDown">0
        on conflict(user_id,node_id,day) do update set upload_bytes=vpn_usage_days.upload_bytes+excluded.upload_bytes,download_bytes=vpn_usage_days.download_bytes+excluded.download_bytes`,
          [JSON.stringify(rows), nodeId],
        );
      });
    return Response.json({ saved }, quiet);
  }
  if (body.op === "ack") {
    const id = typeof body.id === "string" ? body.id.slice(0, 80) : "";
    if (id) {
      await sql`
        update vpn_sync set status = ${body.ok === true ? "ok" : "error"}, detail = ${typeof body.detail === "string" ? body.detail.slice(0, 160) : ""}
        where id = ${id} and node_id = ${nodeId}
      `;
    }
    return Response.json({ ok: true }, quiet);
  }
  return deny(400, "Неизвестное действие");
});

export const setVpnSharedCut = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object" ? (input as { id?: unknown; cut?: unknown }) : {};
    if (typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{8,80}$/.test(raw.id))
      throw new Error("Сервер не найден");
    if (typeof raw.cut !== "boolean") throw new Error("Некорректное действие");
    return { id: raw.id, cut: raw.cut };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      agent_enrolled: boolean;
    }>`select agent_enrolled from vpn_nodes where id = ${data.id}`;
    if (!rows.length) throw new Error("Сервер не найден");
    if (data.cut && !rows[0]?.agent_enrolled)
      throw new Error("Сначала агент должен записать личные ключи");
    await sql`update vpn_nodes set shared_cut = ${data.cut} where id = ${data.id}`;
    await audit(context.userId, null, data.cut ? "cut-shared" : "keep-shared", data.id);
    return readDesk();
  });

export const saveVpnPlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw =
      input && typeof input === "object"
        ? (input as {
            id?: unknown;
            enabled?: unknown;
            price?: unknown;
            days?: unknown;
            deviceCap?: unknown;
            trafficGb?: unknown;
          })
        : {};
    const id = typeof raw.id === "string" ? raw.id : "";
    if (!["base", "trial", "plus", "family"].includes(id)) throw new Error("Тариф не найден");
    if (typeof raw.enabled !== "boolean") throw new Error("Некорректное действие");
    const price = Number(raw.price);
    const days = Number(raw.days);
    const deviceCap = Number(raw.deviceCap);
    if (!Number.isInteger(price) || price < 0 || price > 1_000_000)
      throw new Error("Цена некорректна");
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error("Срок некорректен");
    if (!Number.isInteger(deviceCap) || deviceCap < 1 || deviceCap > 20)
      throw new Error("Лимит устройств некорректен");
    return {
      id,
      enabled: raw.enabled,
      price,
      days,
      deviceCap,
      trafficGb: raw.trafficGb === undefined ? undefined : gbOf(raw.trafficGb),
    };
  })
  .handler(async ({ context, data }): Promise<VpnDesk> => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`
      update vpn_plans
      set enabled = ${data.enabled}, price = ${data.price}, days = ${data.days}, device_cap = ${data.deviceCap}, traffic_bytes = coalesce(${data.trafficGb === undefined ? null : data.trafficGb * GIB}::bigint,traffic_bytes)
      where id = ${data.id}
    `;
    if (data.id === "base" && data.trafficGb !== undefined)
      await sql`update vpn_plan set traffic_bytes=${data.trafficGb * GIB} where id=1`;
    await audit(context.userId, null, "plan", data.id);
    return readDesk();
  });

export async function claimTrialFor(userId: string, hash: string): Promise<VpnShowcase> {
  if (!(await verified(userId))) throw new Error("Сначала подтвердите почту в профиле");
  const plans = await availablePlans();
  const trial = plans.find((p) => p.id === "trial" && p.enabled);
  if (!trial) throw new Error("Пробный период сейчас недоступен");
  await withTransaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`vpn-trial:${hash}`]);
    await tx`select id from "user" where id=${userId} for update`;
    const done = await tx`
      with eligible as (
        select id from "user" where id=${userId} and "emailVerified"=true
          and not exists(select 1 from vpn_passes where user_id=${userId})
          and not exists(select 1 from vpn_trials where user_id=${userId})
          and (select count(*) from vpn_trials where ip_hash=${hash} and claimed_at>now()-interval '7 days')<3
          and exists(select 1 from vpn_plans where id='trial' and enabled=true)
      ), claimed as (
        insert into vpn_trials(user_id,ip_hash) select id,${hash} from eligible on conflict do nothing returning user_id
      ), pass as (
        insert into vpn_passes(user_id,token,until_at,plan_id,quota_reset_at)
        select user_id,${newToken()},now()+${trial.days}*interval '1 day','trial',now() from claimed returning user_id
      ) insert into vpn_audit(id,actor_id,user_id,kind,note)
        select ${crypto.randomUUID()},user_id,user_id,'trial-claim',${String(trial.days)} from pass returning id`;
    if (!done.length) throw new Error("Пробный период уже использован или достигнут лимит выдачи");
  });
  return readShowcase(userId);
}
export async function connectTrial(userId: string, request: Request) { await assertActive(userId); return claimTrialFor(userId, await ipHash(request)); }
export const deviceNameInput = nodeName;
export const claimVpnTrial = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertActive(context.userId);
    const { getRequest } = await import("@tanstack/react-start/server");
    return claimTrialFor(context.userId, await ipHash(getRequest()));
  });
export async function cleanupVpnHistory() {
  const sql = await getSql();
  await sql`delete from vpn_node_events where at<now()-interval '30 days'`;
  await sql`delete from vpn_miss where at<now()-interval '1 day'`;
  await sql`delete from vpn_pulls where at<now()-interval '2 days'`;
}

export const saveVpnThreshold = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((v: unknown) => gbOf(v))
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    await sql`update vpn_settings set suspicious_gb=${data} where id=1`;
    await audit(context.userId, null, "threshold", String(data));
    return readDesk();
  });
