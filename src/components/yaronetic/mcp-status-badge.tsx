import { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { getMcpSettings } from "@/lib/ai/mcp-probe";
import { useTx } from "@/lib/lang";
import { MCP_SETTINGS_CHANGED } from "@/lib/ai/mcp";

export function McpStatusBadge({ ownerId, onClick }: { ownerId: string; onClick: () => void }) {
  const tx = useTx();
  const [summary, setSummary] = useState({ ready: 0, tools: 0, errors: 0 });
  useEffect(() => {
    let mounted = true;
    let latest = 0;
    const refresh = () => {
      const id = ++latest;
      void getMcpSettings().then((rows) => {
        if (!mounted || id !== latest) return;
        const active = rows.filter((row) => row.enabled && row.status === "ready" && row.enabledTools.length > 0);
        setSummary({
          ready: active.length,
          tools: active.reduce((total, row) => total + row.enabledTools.length, 0),
          errors: rows.filter((row) => row.enabled && row.status === "error").length,
        });
      }).catch(() => undefined);
    };
    refresh();
    window.addEventListener(MCP_SETTINGS_CHANGED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      mounted = false;
      window.removeEventListener(MCP_SETTINGS_CHANGED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [ownerId]);
  if (!summary.ready && !summary.errors) return null;
  return <button type="button" onClick={onClick}
    className="press mb-1 inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl px-2 text-xs text-muted">
    <Plug aria-hidden className="size-3.5 shrink-0" />
    {tx({
      ru: `MCP: серверы — ${summary.ready}, инструменты — ${summary.tools}${summary.errors ? `, ошибок — ${summary.errors}` : ""}`,
      en: `MCP: ${summary.ready} server${summary.ready === 1 ? "" : "s"}, ${summary.tools} tool${summary.tools === 1 ? "" : "s"}${summary.errors ? `, ${summary.errors} error${summary.errors === 1 ? "" : "s"}` : ""}`,
      kk: `MCP: ${summary.ready} сервер, ${summary.tools} құрал${summary.errors ? `, ${summary.errors} қате` : ""}`,
    })}
  </button>;
}
