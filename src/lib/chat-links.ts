const SITE_HOSTS = new Set(["vvvion.space", "www.vvvion.space"]);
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
      (url.protocol === "https:" && !url.port && SITE_HOSTS.has(url.hostname));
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
