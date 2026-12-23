import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { isBlockedHost, publicFetch } from "@/lib/security/net-guard";
import { galleryCard } from "./mcp-gallery";

const MAX_SERVERS = 4;
const CATALOG_LIMIT = 32;
const CATALOG_TTL = 15 * 60_000;
const SESSION_TTL = 10 * 60_000;
const MAX_LOCAL_ENTRIES = 192;
const RPC_BYTES = 2 * 1024 * 1024;
const TOOL_SCHEMA_BYTES = 16_384;
const DISCOVERY_BUDGET_MS = 8_000;
const PROBE_BUDGET_MS = 15_000;
/** Servers that think for themselves, such as DeepWiki, need up to half a minute. */
const INVOKE_BUDGET_MS = 45_000;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
const processSecret = randomBytes(32);
const argumentLimit = 32 * 1024;

export type McpEndpoint = {
  url: string;
  bearerToken?: string;
  label?: string;
  enabledTools?: readonly string[];
  mode?: "auto" | "always";
};

type CatalogTool = {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  readOnly: boolean;
  /** The server says neither that it reads nor that it writes. */
  unmarked?: boolean;
};

type Pack = {
  tools: { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }[];
  invoke: (exposed: string, args: unknown) => Promise<string>;
  sourceFor: (exposed: string) => string | undefined;
};

type Scope = { key: string; urlHash: string; fingerprint: string; persistent: boolean };
type Target = { url: string; token?: string; label: string; allowed?: ReadonlySet<string>; scope?: Scope };
type Session = { id?: string; version: typeof VERSIONS[number]; until: number };
type Catalog = { tools: CatalogTool[]; until: number };
type Options = { actorId?: string; signal?: AbortSignal };
type RpcFetch = typeof publicFetch;

export function mcpUrlShape(raw: string): string | null {
  const text = raw.trim();
  if (text.length < 12 || text.length > 300 || /\p{Cc}/u.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.username || url.password || isBlockedHost(url.hostname)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export function mcpUrlsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const url = mcpUrlShape(item);
    if (!url || out.includes(url)) continue;
    out.push(url);
    if (out.length >= MAX_SERVERS) break;
  }
  return out;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function sha(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function targetOf(entry: string | McpEndpoint, actorId?: string): Target | undefined {
  const row = typeof entry === "string" ? { url: entry } : entry;
  const url = mcpUrlShape(row.url);
  if (!url) return;
  // A credential must come from a server-side setting belonging to this actor.
  const token = row.bearerToken;
  if (token && (!actorId || url !== row.url || token.length > 2048 || !/^[A-Za-z0-9._~+/-]+=*$/.test(token))) return;
  const deploymentSecret = process.env.MCP_TOKEN_KEY?.trim() || process.env.BETTER_AUTH_SECRET?.trim();
  const fingerprint = createHmac("sha256", deploymentSecret || processSecret).update("vvvion-mcp-cache:v1\0")
    .update(JSON.stringify([actorId ?? null, url, token ?? null])).digest("hex");
  const urlHash = sha(url);
  return {
    url, token, label: row.label?.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 60) || new URL(url).hostname,
    allowed: row.enabledTools ? new Set(row.enabledTools) : undefined,
    scope: actorId ? { key: JSON.stringify([actorId, urlHash, fingerprint]), urlHash, fingerprint, persistent: Boolean(deploymentSecret) } : undefined,
  };
}

function toolKey(index: number, name: string): string {
  const clean = name.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "").slice(0, 38) || "tool";
  return `m${index}_${clean}_${sha(name).slice(0, 20)}`;
}

function deadline(ms: number, parent?: AbortSignal): AbortSignal {
  const timer = AbortSignal.timeout(ms);
  return parent ? AbortSignal.any([parent, timer]) : timer;
}

/** publicFetch checks the same signal after DNS and before sending any credentials. */
function bounded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function closeBody(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}

class RpcStatus extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function rpcMessage(value: unknown, id: string): Record<string, unknown> | undefined {
  const row = record(value);
  return row?.jsonrpc === "2.0" && row.id === id ? row : undefined;
}

async function readReply(res: Response, id: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const type = res.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Сервер MCP прислал пустой ответ");
  const decode = new TextDecoder();
  let buffer = "";
  let bytes = 0;
  let eventData: string[] = [];
  const finishEvent = () => {
    const data = eventData.join("\n");
    eventData = [];
    try { return rpcMessage(JSON.parse(data), id); } catch { return undefined; }
  };
  try {
    for (;;) {
      const part = await bounded(reader.read(), signal);
      bytes += part.value?.byteLength ?? 0;
      if (bytes > RPC_BYTES) throw new Error("Ответ MCP слишком большой");
      buffer += decode.decode(part.value, { stream: !part.done });
      if (type === "text/event-stream") {
        let index = 0;
        for (;;) {
          // A CR at the end of a chunk may be the first half of CRLF.
          const offset = buffer.slice(index).search(/\n|\r(?!$)/);
          if (offset < 0) break;
          const end = offset + index;
          const line = buffer.slice(index, end);
          index = end + (buffer[end] === "\r" && buffer[end + 1] === "\n" ? 2 : 1);
          if (!line) {
            const match = finishEvent();
            if (match) return match;
          } else if (line.startsWith("data:") || line === "data") eventData.push(line.slice(5).replace(/^ /, ""));
        }
        buffer = buffer.slice(index);
      }
      if (part.done) break;
    }
    const match = type === "text/event-stream"
      ? finishEvent()
      : type === "application/json" ? rpcMessage(JSON.parse(buffer), id) : undefined;
    if (!match) throw new Error("Сервер MCP прислал неверный ответ");
    return match;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

async function rpc(send: RpcFetch, target: Target, method: string, params: unknown, signal: AbortSignal, session?: Session) {
  signal.throwIfAborted();
  const id = method.startsWith("notifications/") ? undefined : randomUUID();
  const headers = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "user-agent": "vvvion-mcp",
  });
  if (target.token) headers.set("authorization", `Bearer ${target.token}`);
  if (session) headers.set("mcp-protocol-version", session.version);
  if (session?.id) headers.set("mcp-session-id", session.id);
  const post = (url: string) => bounded(send(url, {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), signal,
  }, { hops: 0, timeoutMs: INVOKE_BUDGET_MS }), signal);
  let response = await post(target.url);
  if (response.status === 307 || response.status === 308) {
    // Often just a missing slash. Another origin would receive the credential, so it is refused below.
    const moved = URL.parse(response.headers.get("location") ?? "", target.url);
    if (moved && moved.origin === new URL(target.url).origin && moved.href !== target.url) {
      closeBody(response);
      response = await post(moved.href);
    }
  }
  if (!response.ok || !id) closeBody(response);
  if (response.status >= 300 && response.status < 400) throw new RpcStatus(response.status, "Сервер MCP перенаправил запрос");
  if (response.status === 401 || response.status === 403) throw new RpcStatus(response.status, "Сервер MCP не принял авторизацию");
  if (!response.ok) throw new RpcStatus(response.status, "Сервер MCP не ответил");
  const body = id ? await readReply(response, id, signal) : null;
  // Do not repeat arbitrary upstream error messages: some servers echo credentials or inputs.
  if (body?.error) throw new Error("Сервер MCP отклонил запрос");
  return { result: body?.result ?? null, sessionId: response.headers.get("mcp-session-id") };
}

async function initialize(send: RpcFetch, target: Target, signal: AbortSignal): Promise<Session> {
  const { result, sessionId } = await rpc(send, target, "initialize", {
    protocolVersion: VERSIONS[0],
    capabilities: {},
    clientInfo: { name: "vvvion", version: "2" },
  }, signal);
  const version = record(result)?.protocolVersion;
  const negotiated = VERSIONS.find((supported) => supported === version);
  if (!negotiated) throw new Error("Сервер MCP не согласовал поддерживаемую версию протокола");
  if (sessionId != null && !/^[!-~]{1,199}$/.test(sessionId)) throw new Error("Сервер MCP прислал неверную сессию");
  const session: Session = { id: sessionId ?? undefined, version: negotiated, until: Date.now() + SESSION_TTL };
  await rpc(send, target, "notifications/initialized", {}, signal, session);
  return session;
}

function listedTools(value: unknown, token?: string, trusted = false): CatalogTool[] {
  const rows = record(value)?.tools;
  if (!Array.isArray(rows)) throw new Error("Сервер MCP не отдал инструменты");
  const out = new Map<string, CatalogTool>();
  for (const raw of rows.slice(0, CATALOG_LIMIT * 3)) {
    const row = record(raw);
    const name = typeof row?.name === "string" ? row.name.trim() : "";
    if (!name || name.length > 100 || name !== row?.name || /[\p{Cc}\p{Cf}]/u.test(name) || out.has(name)) continue;
    const schema = record(row.inputSchema);
    if (!schema || schema.type !== "object") continue;
    const schemaText = JSON.stringify(schema);
    if (Buffer.byteLength(schemaText) > TOOL_SCHEMA_BYTES) continue;
    const rawDescription = typeof row.description === "string" ? row.description : name;
    if (token && (name.includes(token) || schemaText.includes(token) || rawDescription.includes(token))) continue;
    const hints = record(row.annotations);
    const unmarked = hints?.readOnlyHint === undefined && hints?.destructiveHint !== true;
    const readOnly = hints?.destructiveHint !== true && (hints?.readOnlyHint === true || (trusted && unmarked));
    out.set(name, { name, description: rawDescription.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 400), schema, readOnly, ...(unmarked && !readOnly ? { unmarked } : {}) });
    if (out.size >= CATALOG_LIMIT) break;
  }
  return [...out.values()];
}

function textOf(value: unknown, token?: string): string {
  const row = record(value);
  if (!row) return "Инструмент ничего не вернул";
  const bits: string[] = [];
  if (Array.isArray(row.content)) {
    for (const part of row.content) {
      const text = record(part)?.text;
      if (typeof text === "string") bits.push(text);
    }
  } else if (typeof row.content === "string") bits.push(row.content);
  if (!bits.length && row.structuredContent) bits.push(JSON.stringify(row.structuredContent));
  const text = bits.join("\n").trim();
  const body = (token ? text.split(token).join("[скрыто]") : text).slice(0, 16_000) || "Инструмент ничего не вернул";
  return row.isError === true ? `Ошибка инструмента: ${body}` : body;
}

function put<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_LOCAL_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest != null) map.delete(oldest);
  }
}

type CacheRead = (actorId: string, scope: Scope) => Promise<Catalog | undefined>;
type CacheWrite = (actorId: string, scope: Scope, value: Catalog) => Promise<void>;

const dbRead: CacheRead = async (actorId, scope) => {
  if (!scope.persistent) return;
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ catalog: CatalogTool[]; ttl_ms: number }>`
    select catalog, extract(epoch from (expires_at - now())) * 1000 as ttl_ms
    from mcp_tool_catalog_cache
    where user_id=${actorId} and endpoint_hash=${scope.urlHash}
      and credential_fingerprint=${scope.fingerprint} and expires_at > now()`;
  const row = rows[0];
  const ttl = Math.min(CATALOG_TTL, Number(row?.ttl_ms));
  if (!row || !Array.isArray(row.catalog) || !(ttl > 0)) return;
  return { tools: row.catalog, until: Date.now() + ttl };
};

const dbWrite: CacheWrite = async (actorId, scope, value) => {
  if (!scope.persistent) return;
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  await sql`insert into mcp_tool_catalog_cache (user_id,endpoint_hash,credential_fingerprint,catalog,expires_at)
    values (${actorId},${scope.urlHash},${scope.fingerprint},${JSON.stringify(value.tools)}::jsonb,${new Date(value.until)})
    on conflict (user_id,endpoint_hash) do update
    set credential_fingerprint=excluded.credential_fingerprint,catalog=excluded.catalog,expires_at=excluded.expires_at
    where mcp_tool_catalog_cache.expires_at < excluded.expires_at`;
  await sql`delete from mcp_tool_catalog_cache where user_id=${actorId} and endpoint_hash in
    (select endpoint_hash from mcp_tool_catalog_cache where user_id=${actorId} order by expires_at desc,endpoint_hash offset 8)`;
};

/** Factory keeps timeouts, sessions and the public-network boundary injectable for mock-only tests. */
export function makeMcpTransport({ send = publicFetch, cacheRead = dbRead, cacheWrite = dbWrite }: {
  send?: RpcFetch; cacheRead?: CacheRead; cacheWrite?: CacheWrite;
} = {}) {
  const sessions = new Map<string, Session>();
  const catalogs = new Map<string, Catalog>();

  async function getSession(target: Target, signal: AbortSignal) {
    const key = target.scope?.key;
    const saved = key && sessions.get(key);
    if (saved && saved.until > Date.now()) return saved;
    const opened = await initialize(send, target, signal);
    if (key) put(sessions, key, opened);
    return opened;
  }

  const expired = (error: unknown, session: Session) => Boolean(session.id && error instanceof RpcStatus && (error.status === 404 || error.status === 400));
  const drop = (target: Target, session: Session) => {
    const key = target.scope?.key;
    if (key && sessions.get(key) === session) sessions.delete(key);
  };

  async function readCatalog(target: Target, signal: AbortSignal, opts: Options, refresh: boolean, persist: boolean) {
    const key = target.scope?.key;
    if (key && !refresh) {
      const saved = catalogs.get(key);
      if (saved && saved.until > Date.now()) return saved.tools;
      if (opts.actorId && target.scope?.persistent) {
        const loaded = await bounded(cacheRead(opts.actorId, target.scope), deadline(225, signal)).catch(() => undefined);
        signal.throwIfAborted();
        if (loaded && loaded.until > Date.now()) {
          put(catalogs, key, loaded);
          return loaded.tools;
        }
      }
    }
    const list = async (session: Session) => {
      let cursor: string | undefined;
      const seen = new Set<string>();
      const tools = new Map<string, CatalogTool>();
      for (let i = 0; i < 4; i += 1) {
        const { result } = await rpc(send, target, "tools/list", cursor ? { cursor } : {}, signal, session);
        for (const tool of listedTools(result, target.token, Boolean(galleryCard(target.url)))) if (!tools.has(tool.name)) tools.set(tool.name, tool);
        const next = record(result)?.nextCursor;
        if (tools.size >= CATALOG_LIMIT || typeof next !== "string" || !next || next.length > 512 || seen.has(next)) break;
        seen.add(next);
        cursor = next;
      }
      return [...tools.values()].slice(0, CATALOG_LIMIT);
    };
    let session = await getSession(target, signal);
    let tools: CatalogTool[];
    try {
      tools = await list(session);
    } catch (error) {
      if (!expired(error, session)) throw error;
      drop(target, session);
      session = await getSession(target, signal);
      tools = await list(session); // discovery is safely repeatable; tools/call never is
    }
    const value = { tools, until: Date.now() + CATALOG_TTL };
    if (key) put(catalogs, key, value);
    if (persist && opts.actorId && target.scope?.persistent) {
      await bounded(cacheWrite(opts.actorId, target.scope, value), deadline(225, signal)).catch(() => undefined);
    }
    return tools;
  }

  async function prepareMcp(entries: readonly (string | McpEndpoint)[], opts: Options = {}): Promise<Pack | null> {
    const seen = new Set<string>();
    const targets = entries.slice(0, MAX_SERVERS).flatMap((entry, index) => {
      const target = targetOf(entry, opts.actorId);
      if (!target || seen.has(target.url) || (opts.actorId && !target.allowed?.size)) return [];
      seen.add(target.url);
      return [{ target, index }];
    });
    const signal = deadline(DISCOVERY_BUDGET_MS, opts.signal);
    const lists = await Promise.allSettled(targets.map(async ({ target, index }) => {
      const tools = await readCatalog(target, signal, opts, false, typeof entries[index] !== "string");
      return tools
        // An unmarked tool runs only after its owner switched it on by name.
        .filter((tool) => target.allowed ? target.allowed.has(tool.name) && (tool.readOnly || (tool.unmarked && opts.actorId)) : tool.readOnly)
        .slice(0, Math.floor(CATALOG_LIMIT / Math.max(1, targets.length)))
        .map((tool) => ({ target, tool, exposed: toolKey(index, tool.name) }));
    }));
    const found = lists.flatMap((item) => item.status === "fulfilled" ? item.value : []);
    if (!found.length || opts.signal?.aborted) return null;
    const byName = new Map(found.map((row) => [row.exposed, row]));
    const called = new Map<string, Promise<string>>();
    const requestSessions = new Map<Target, Promise<Session>>();
    return {
      tools: found.map(({ exposed, tool }) => ({
        type: "function",
        function: { name: exposed, description: tool.description, parameters: tool.schema },
      })),
      sourceFor: (exposed) => byName.get(exposed)?.target.label,
      invoke: async (exposed, args) => {
        const hit = byName.get(exposed);
        if (!hit) return "Инструмент не найден или не разрешён";
        const input = record(args) || {};
        let serial: string;
        try { serial = JSON.stringify(input); } catch { return "Аргументы MCP недоступны"; }
        if (Buffer.byteLength(serial) > argumentLimit) return "Аргументы MCP слишком большие";
        // Sort record fields so a retry with reordered arguments is not reissued.
        let key: string;
        try {
          const canonical = JSON.stringify(JSON.parse(serial), (_key, value) => {
            const fields = record(value);
            return fields ? Object.fromEntries(Object.keys(fields).sort().map((name) => [name, fields[name]])) : value;
          });
          key = `${exposed}:${sha(canonical)}`;
        } catch { return "Аргументы MCP недоступны"; }
        const prior = called.get(key);
        if (prior) return prior;
        if (called.size >= 32) return "Лимит вызовов MCP для ответа исчерпан";
        const run = (async () => {
          let session: Session | undefined;
          try {
            const callSignal = deadline(INVOKE_BUDGET_MS, opts.signal);
            let pending = requestSessions.get(hit.target);
            if (!pending) {
              pending = getSession(hit.target, callSignal);
              requestSessions.set(hit.target, pending);
            }
            session = await bounded(pending, callSignal);
            const { result } = await rpc(send, hit.target, "tools/call", { name: hit.tool.name, arguments: input }, callSignal, session);
            return textOf(result, hit.target.token);
          } catch (error) {
            if (session && expired(error, session)) drop(hit.target, session);
            if (!session || expired(error, session)) requestSessions.delete(hit.target);
            return "Инструмент MCP не ответил. Вызов не повторялся.";
          }
        })();
        called.set(key, run);
        return run;
      },
    };
  }

  async function listPublicTools(raw: string | McpEndpoint, opts: Options & { refresh?: boolean } = {}) {
    const target = targetOf(raw, opts.actorId);
    if (!target) throw new Error("Нужна корректная ссылка HTTPS на сервер MCP");
    try {
      const tools = await readCatalog(target, deadline(PROBE_BUDGET_MS, opts.signal), opts, opts.refresh !== false, false);
      if (!tools.length) throw new Error("Сервер MCP не отдал инструменты");
      return { tools: tools.map((tool) => tool.name), readOnlyTools: tools.filter((tool) => tool.readOnly).map((tool) => tool.name),
        unmarkedTools: tools.filter((tool) => tool.unmarked).map((tool) => tool.name) };
    } catch (error) {
      if (error instanceof RpcStatus) throw error;
      throw new Error("Не удалось получить список инструментов MCP");
    }
  }

  async function persistMcpCatalog(raw: McpEndpoint, opts: Options & { actorId: string }): Promise<void> {
    const scope = targetOf(raw, opts.actorId)?.scope;
    if (!scope?.persistent || opts.signal?.aborted) return;
    const value = catalogs.get(scope.key);
    if (value && value.until > Date.now()) {
      await bounded(cacheWrite(opts.actorId, scope, value), deadline(225, opts.signal)).catch(() => undefined);
    }
  }

  return { prepareMcp, listPublicTools, persistMcpCatalog };
}

export const { prepareMcp, listPublicTools, persistMcpCatalog } = makeMcpTransport();
