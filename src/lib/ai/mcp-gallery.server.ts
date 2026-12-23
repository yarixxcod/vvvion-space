import { MCP_GALLERY, type McpCardState } from "./mcp-gallery";
import { listPublicTools } from "./mcp.server";

const GOOD_MS = 60 * 60_000;
const BAD_MS = 5 * 60_000;
const FIRST_WAIT_MS = 6_000;
const states = new Map<string, McpCardState & { until: number }>();
const running = new Map<string, Promise<void>>();

function check(id: string, endpoint: string) {
  const job = running.get(id) ?? listPublicTools({ url: endpoint }, { refresh: true })
    .then(({ tools }) => ({ state: "ok" as const, tools: tools.length }), () => ({ state: "down" as const, tools: 0 }))
    .then((found) => { states.set(id, { id, ...found, checkedAt: new Date().toISOString(), until: Date.now() + (found.state === "ok" ? GOOD_MS : BAD_MS) }); })
    .finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

/** The real handshake and tool list, made by this server; nothing here is assumed. */
export async function readMcpGallery(): Promise<McpCardState[]> {
  // Local browser checks run without calling other people's servers.
  const stale = process.env.VV_NO_OUTBOUND === "1" ? [] : MCP_GALLERY.filter(({ id }) => (states.get(id)?.until ?? 0) < Date.now());
  const jobs = stale.map(({ id, endpoint }) => check(id, endpoint));
  if (stale.some(({ id }) => !states.has(id)))
    await Promise.race([Promise.all(jobs), new Promise((resolve) => setTimeout(resolve, FIRST_WAIT_MS))]);
  return MCP_GALLERY.map(({ id }) => {
    const row = states.get(id);
    return row ? { id, state: row.state, tools: row.tools, checkedAt: row.checkedAt } : { id, state: "checking", tools: 0, checkedAt: null };
  });
}
