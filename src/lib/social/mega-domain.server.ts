import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import { isBlockedHost, isBlockedIp } from "../security/net-guard.ts";

export function normalizeMegaDomain(value: string, suffix = ""): string {
  const raw = value.trim().replace(/\.$/, "");
  const name = /^[\p{L}\p{N}\p{M}.-]+$/u.test(raw) ? domainToASCII(raw).toLowerCase() : "";
  if (
    !name || name.length > 253 || !name.includes(".") || isIP(name) || isBlockedHost(name) ||
    /\.(?:test|invalid|example|onion|lan|home|arpa|corp)$/.test(name) ||
    name.split(".").some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  ) {
    throw new Error("Нужен полный публичный домен без порта и пути");
  }
  if (suffix) {
    const zone = normalizeMegaDomain(suffix.trim().replace(/^\./, ""));
    if (name !== zone && !name.endsWith(`.${zone}`)) throw new Error(`Домен должен быть в зоне ${zone}`);
  }
  return name;
}

type DnsAnswer = { Status?: number; Answer?: { type: number; data: string }[] };

export function megaDnsAddresses(value: DnsAnswer, type: 1 | 28): string[] {
  if (value.Status === 3) return [];
  if (value.Status !== 0) throw new Error("Резолвер DNS не ответил");
  return (value.Answer ?? []).filter((row) => row.type === type).map(({ data }) => {
    if (isIP(data) !== (type === 1 ? 4 : 6) || isBlockedIp(data)) {
      throw new Error("DNS указывает на внутренний или зарезервированный адрес");
    }
    return data;
  });
}

export function compareMegaDns(domain: string, host: string, answers: string[][], ipv6: string[]) {
  const addresses = [...new Set(answers.flat().concat(ipv6))].sort();
  if (!addresses.length) {
    return { status: "pending" as const, detail: `Создайте ${domain} A ${host} (TTL 60–300 с) и проверьте снова` };
  }
  if (!ipv6.length && answers.every((rows) => rows.length > 0 && rows.every((address) => address === host))) {
    return { status: "ok" as const, detail: `A → ${host}` };
  }
  return { status: "mismatch" as const, detail: `Найдено: ${addresses.join(", ").slice(0, 160)}. Ожидается только A → ${host}` };
}

export async function checkMegaDns(domain: string, host: string) {
  if (isIP(host) !== 4 || isBlockedIp(host)) throw new Error("Для домена диска нужен публичный IPv4 сервера");
  const resolvers = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];
  const reports = await Promise.all(resolvers.map(async (resolver) => {
    const answer = async (type: 1 | 28) => {
      const url = new URL(resolver);
      url.search = new URLSearchParams({ name: domain, type: String(type) }).toString();
      const response = await fetch(url, {
        headers: { accept: "application/dns-json", "cache-control": "no-cache" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error("Резолвер DNS недоступен");
      return megaDnsAddresses(await response.json(), type);
    };
    return Promise.all([answer(1), answer(28)]);
  }));
  return compareMegaDns(domain, host, reports.map(([a]) => a), reports.flatMap(([, aaaa]) => aaaa));
}
