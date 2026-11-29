export type ConnectRoute = {
  block: string[];
  proxy: string[];
  outbound: string;
  final: "direct" | "proxy";
};

export const EMPTY_ROUTE: ConnectRoute = { block: [], proxy: [], outbound: "", final: "direct" };

const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;

export function normalizeDomain(value: string): string | null {
  let text = value.trim().toLowerCase().replace(/\.$/, "");
  if (text.startsWith("*.")) text = text.slice(2);
  else if (text.startsWith(".")) text = text.slice(1);
  if (!text || text.includes("..") || /[:/@\s]/.test(text)) return null;
  return DOMAIN.test(text) ? text : null;
}

export function domainList(value: unknown, label: string): string[] {
  const raw = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").join("\n")
    : typeof value === "string"
      ? value
      : "";
  if (raw.length > 8000) throw new Error(`${label}: список слишком длинный`);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/[\n,;]+/)) {
    const item = line.trim();
    if (!item || item.startsWith("#")) continue;
    const domain = normalizeDomain(item);
    if (!domain) throw new Error(`${label}: нужна строка с доменом, без ссылки и без адреса`);
    if (seen.has(domain)) continue;
    seen.add(domain);
    out.push(domain);
    if (out.length > 80) throw new Error(`${label}: не больше 80 доменов`);
  }
  return out;
}

export function assertOutbound(value: string): string {
  const uri = value.trim();
  if (!uri) return "";
  if (uri.length > 2000 || !/^(vless|hy2|hysteria2):\/\/\S+$/i.test(uri))
    throw new Error("Нужна одна ссылка vless:// или hy2://");
  let host = "";
  let port = "";
  try {
    const parsed = new URL(uri);
    host = parsed.hostname;
    port = parsed.port;
  } catch {
    throw new Error("Ссылка исходящего сервера не разбирается");
  }
  if (!host || !port) throw new Error("В ссылке нужны адрес и порт");
  return uri;
}

/** Admin form. An empty outbound field keeps the link already stored. */
export function routeFromAdmin(input: unknown, currentOutbound = ""): ConnectRoute {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const block = domainList(raw.block, "Фильтр");
  const blocked = new Set(block);
  const proxy = domainList(raw.proxy, "Домены ссылки").filter((domain) => !blocked.has(domain));
  let outbound = currentOutbound;
  if (raw.clearOutbound === true) outbound = "";
  else if (typeof raw.outbound === "string" && raw.outbound.trim()) outbound = assertOutbound(raw.outbound);
  const final = raw.final === "proxy" ? "proxy" : "direct";
  if ((final === "proxy" || proxy.length > 0) && !outbound)
    throw new Error("Сначала вставьте ссылку vless:// или hy2://");
  return { block, proxy, outbound, final };
}

export function encodeConnectRoute(route: ConnectRoute): string {
  if (!route.block.length && !route.proxy.length && !route.outbound && route.final !== "proxy") return "";
  return JSON.stringify({
    block: route.block,
    proxy: route.proxy,
    outbound: route.outbound,
    final: route.final,
  });
}

export function decodeConnectRoute(raw: string): ConnectRoute {
  const text = raw.trim();
  if (!text) return { ...EMPTY_ROUTE };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Сохранённый фильтр повреждён");
  }
  const row = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  return routeFromAdmin(
    {
      block: row.block,
      proxy: row.proxy,
      outbound: typeof row.outbound === "string" ? row.outbound : "",
      clearOutbound: typeof row.outbound !== "string" || !row.outbound,
      final: row.final,
    },
    "",
  );
}

/** Host and port only. Never the userinfo. */
export function outboundLabel(uri: string): string {
  if (!uri) return "";
  try {
    const parsed = new URL(uri);
    if (!parsed.hostname) return "ссылка задана";
    const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();
    const name = scheme === "hysteria2" ? "hy2" : scheme;
    return `${name} · ${parsed.hostname}${parsed.port ? ":" + parsed.port : ""}`;
  } catch {
    return "ссылка задана";
  }
}
