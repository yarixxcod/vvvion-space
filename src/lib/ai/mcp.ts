export type McpLink = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  tools: string[];
};

// Old installations stored these links per browser. Read only for manual re-connection.
const KEY = "vvvion.mcp";
const MAX = 4;

export function loadMcp(): McpLink[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<McpLink>;
      const url = typeof row.url === "string" ? row.url.trim() : "";
      if (!url.startsWith("https://") || url.length > 300) return [];
      const name = (typeof row.name === "string" ? row.name : "").trim().slice(0, 40) || hostOf(url);
      const tools = Array.isArray(row.tools) ? row.tools.filter((tool): tool is string => typeof tool === "string").slice(0, 24) : [];
      return [{ id: typeof row.id === "string" && row.id ? row.id.slice(0, 40) : crypto.randomUUID(), name, url, enabled: row.enabled !== false, tools }];
    }).slice(0, MAX);
  } catch {
    return [];
  }
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "MCP";
  }
}

/** Connections per account. */
export const MCP_MAX = 8;

export type McpMode = "auto" | "always";
export type AccountMcpLink = {
  id: string;
  label: string;
  endpoint: string;
  enabled: boolean;
  mode: McpMode;
  tools: string[];
  readOnlyTools: string[];
  /** Not described as reading or writing; the owner decides. */
  unmarkedTools: string[];
  enabledTools: string[];
  authenticated: boolean;
  status: "ready" | "error";
  checkedAt: string;
  revision: number;
};

export type AccountMcpChange =
  | { action: "add"; endpoint: string; label: string; token?: string }
  | { action: "update"; id: string; revision: number; enabled: boolean; mode: McpMode; enabledTools: string[] }
  | { action: "refresh"; id: string; revision: number; token?: string; removeToken?: boolean }
  | { action: "remove"; id: string; revision: number };

export const MCP_SETTINGS_CHANGED = "vvvion:mcp-settings-change";
