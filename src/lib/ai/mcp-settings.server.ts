import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { checkChatRate } from "./chat-rate.server";
import { MCP_MAX, type AccountMcpChange, type AccountMcpLink, type McpMode } from "./mcp";
import { listPublicTools, mcpUrlShape, persistMcpCatalog, type McpEndpoint } from "./mcp.server";
import { normalizeMcpToken, openMcpToken, sealMcpToken } from "./mcp-credentials.server";

type Row = {
  id: string;
  label: string;
  endpoint: string;
  enabled: boolean;
  mode: McpMode;
  credential: string | null;
  observed_tools: string[];
  readonly_tools: string[];
  unmarked_tools: string[] | null;
  enabled_tools: string[];
  status: "ready" | "error";
  checked_at: string | Date;
  revision: number;
};

function visible(row: Row): AccountMcpLink {
  return {
    id: row.id, label: row.label, endpoint: row.endpoint, enabled: row.enabled, mode: row.mode,
    tools: row.observed_tools, readOnlyTools: row.readonly_tools, unmarkedTools: row.unmarked_tools ?? [], enabledTools: row.enabled_tools,
    authenticated: row.credential !== null, status: row.status,
    checkedAt: new Date(row.checked_at).toISOString(), revision: row.revision,
  };
}

async function accountRows(actorId: string) {
  const sql = await getSql();
  return sql<Row>`select * from mcp_account_servers where user_id = ${actorId} order by slot`;
}

export async function listAccountMcp(actorId: string) {
  return (await accountRows(actorId)).map(visible);
}

export async function loadAccountMcp(actorId: string): Promise<Array<McpEndpoint & { mode: McpMode }>> {
  return (await accountRows(actorId)).flatMap((row) => {
    if (!row.enabled || row.status !== "ready" || !row.enabled_tools.length) return [];
    try {
      return [{ url: row.endpoint, mode: row.mode, label: row.label,
        bearerToken: row.credential ? openMcpToken(row.credential, actorId, row.endpoint) : undefined,
        enabledTools: row.enabled_tools,
      }];
    } catch {
      // Do not silently use this endpoint anonymously with broken credentials.
      return [];
    }
  });
}

function cleanEndpoint(raw: string) {
  const endpoint = mcpUrlShape(raw);
  // Don't allow URL-based credentials to leak through metadata or diagnostics.
  if (!endpoint || /[?#]/.test(raw)) throw new Error("MCP_INVALID_ENDPOINT");
  return endpoint;
}

function boundedTools(incoming: string[]) {
  return [...new Set(incoming)].slice(0, 32);
}

async function probe(actorId: string, url: string, bearerToken: string | undefined, signal: AbortSignal, listTools: typeof listPublicTools) {
  const rate = await checkChatRate(`mcp-settings:${actorId}`, 12);
  if (rate !== 200) throw new Error(rate === 429 ? "MCP_BUSY" : "MCP_LOAD_FAILED");
  try {
    const result = await listTools({ url, bearerToken }, { actorId, refresh: true, signal });
    const tools = boundedTools(result.tools);
    const readOnly = boundedTools(result.readOnlyTools).filter((tool) => tools.includes(tool));
    const unmarked = boundedTools(result.unmarkedTools ?? []).filter((tool) => tools.includes(tool) && !readOnly.includes(tool));
    return { tools, readOnly, unmarked };
  } catch {
    throw new Error("MCP_PROBE_FAILED");
  }
}

export async function changeAccountMcp(actorId: string, input: AccountMcpChange, signal: AbortSignal, listTools = listPublicTools) {
  const sql = await getSql();
  if (input.action === "add") {
    const url = cleanEndpoint(input.endpoint);
    const label = Array.from(input.label).filter((char) => char >= " " && char.charCodeAt(0) !== 127).join("").trim().slice(0, 40) || new URL(url).hostname.slice(0, 40);
    const existing = await accountRows(actorId);
    if (existing.some((row) => row.endpoint === url)) throw new Error("MCP_ALREADY_ADDED");
    if (existing.length >= MCP_MAX) throw new Error("MCP_LIMIT");
    const token = normalizeMcpToken(input.token);
    const credential = token ? sealMcpToken(token, actorId, url) : null;
    const { tools, readOnly, unmarked } = await probe(actorId, url, token, signal, listTools);
    const inserted = await sql<{ id: string }>`
      insert into mcp_account_servers (user_id, id, slot, label, endpoint, credential, observed_tools, readonly_tools, unmarked_tools, enabled_tools, mode, status)
      select ${actorId}, ${randomUUID()}::uuid, slots.slot, ${label}, ${url}, ${credential},
        ${JSON.stringify(tools)}::jsonb, ${JSON.stringify(readOnly)}::jsonb, ${JSON.stringify(unmarked)}::jsonb,
        ${JSON.stringify(readOnly)}::jsonb, 'always', 'ready'
      from generate_series(0, 7) as slots(slot)
      where not exists (select 1 from mcp_account_servers m where m.user_id = ${actorId} and m.slot = slots.slot)
      order by slots.slot limit 1
      on conflict do nothing returning id`;
    if (!inserted.length) throw new Error("MCP_CONFLICT");
    await persistMcpCatalog({ url, bearerToken: token }, { actorId, signal }).catch(() => undefined);
  } else if (input.action === "remove") {
    const gone = await sql`delete from mcp_account_servers where user_id = ${actorId} and id = ${input.id} and revision = ${input.revision} returning id`;
    if (!gone.length) throw new Error("MCP_CONFLICT");
  } else {
    const [row] = await sql<Row>`select * from mcp_account_servers where user_id = ${actorId} and id = ${input.id} and revision = ${input.revision}`;
    if (!row) throw new Error("MCP_CONFLICT");
    if (input.action === "update") {
      const tools = boundedTools(input.enabledTools).filter((tool) => row.readonly_tools.includes(tool) || row.unmarked_tools?.includes(tool));
      const updated = await sql`update mcp_account_servers set mode = ${input.mode}, enabled = ${input.enabled},
        enabled_tools = ${JSON.stringify(tools)}::jsonb, revision = revision + 1
        where user_id = ${actorId} and id = ${row.id} and revision = ${row.revision} returning id`;
      if (!updated.length) throw new Error("MCP_CONFLICT");
    } else {
      const supplied = normalizeMcpToken(input.token);
      const token = input.removeToken ? undefined : supplied ?? (row.credential ? openMcpToken(row.credential, actorId, row.endpoint) : undefined);
      const credential = input.removeToken ? null : supplied ? sealMcpToken(supplied, actorId, row.endpoint) : row.credential;
      const changedCredential = Boolean(supplied) || Boolean(input.removeToken && row.credential);
      let observed: Awaited<ReturnType<typeof probe>>;
      try {
        observed = await probe(actorId, row.endpoint, token, signal, listTools);
      } catch (error) {
        // A failed replacement must not break an existing working credential or disclose why it failed.
        if (error instanceof Error && error.message === "MCP_PROBE_FAILED" && !changedCredential && !signal.aborted) {
          await sql`update mcp_account_servers set status = 'error', checked_at = now(), revision = revision + 1
            where user_id = ${actorId} and id = ${row.id} and revision = ${row.revision}`;
        }
        throw error;
      }
      // Another account may offer other tools: start again from the reading ones.
      const kept = row.enabled_tools.filter((tool) => observed.readOnly.includes(tool) || observed.unmarked.includes(tool));
      const enabledTools = changedCredential || !kept.length ? observed.readOnly : kept;
      const updated = await sql`update mcp_account_servers set credential = ${credential},
        observed_tools = ${JSON.stringify(observed.tools)}::jsonb, readonly_tools = ${JSON.stringify(observed.readOnly)}::jsonb,
        unmarked_tools = ${JSON.stringify(observed.unmarked)}::jsonb,
        enabled_tools = ${JSON.stringify(enabledTools)}::jsonb, status = 'ready', checked_at = now(), revision = revision + 1
        where user_id = ${actorId} and id = ${row.id} and revision = ${row.revision} returning id`;
      if (!updated.length) throw new Error("MCP_CONFLICT");
      await persistMcpCatalog({ url: row.endpoint, bearerToken: token }, { actorId, signal }).catch(() => undefined);
    }
  }
  return listAccountMcp(actorId);
}
