import { isSiteHost } from "./site-hosts.ts";
export type ChatTarget = { url: string; href: string; internal: boolean; host: string };
/** Resolve exact own origins; no executable schemes, userinfo or lookalike host suffixes. */
export function chatTarget(value: unknown, origin = "https://vvvion.space"): ChatTarget | null {
  if (
    typeof value !== "string" ||
    value.length > 2400 ||
    Array.from(value).some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
  )
    return null;
  try {
    const base = new URL(origin),
      url = new URL(value, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const internal =
      url.origin === base.origin ||
      (url.protocol === "https:" && !url.port && isSiteHost(url.hostname));
    return {
      url: url.href,
      internal,
      host: url.hostname,
      href: internal
        ? url.pathname + url.search + url.hash
        : "/out?url=" + encodeURIComponent(url.href),
    };
  } catch {
    return null;
  }
}
export function textLinks(text: string): string[] {
  const prose = text.replace(
    /```[^\n]*\n[\s\S]*?(?:```|$)|~~~[^\n]*\n[\s\S]*?(?:~~~|$)|`[^`\n]*`/g,
    "",
  );
  const urls = prose.match(/https?:\/\/[^\s<>"`]+/gi) || [];
  return [
    ...new Set(
      urls.map((raw) => {
        let url = raw.replace(/[.,!?;:]+$/, "");
        while (
          url.endsWith(")") &&
          (url.match(/\)/g)?.length || 0) > (url.match(/\(/g)?.length || 0)
        )
          url = url.slice(0, -1);
        return url;
      }),
    ),
  ].slice(0, 2);
}

export function chatFileTarget(value: unknown, origin?: string) {
  const target = chatTarget(value, origin);
  if (!target?.internal) return null;
  const url = new URL(target.url);
  const match = /^\/api\/(disk|mega|circle-file|post-file)\/[A-Za-z0-9_-]{8,80}$/.exec(url.pathname);
  if (!match) return null;
  url.searchParams.delete("dl");
  if (match[1] === "mega") url.searchParams.set("proxy", "1");
  const src = url.pathname + url.search;
  url.searchParams.set("dl", "1");
  return { src, download: url.pathname + url.search };
}
