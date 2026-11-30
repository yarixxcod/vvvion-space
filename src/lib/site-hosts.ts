/** First-party names. The regional mirror is rus.vvvion.space, never ru.vvvion.space. */
export const MAIN_HOST = "vvvion.space";
export const MIRROR_HOST = "rus.vvvion.space";
export const MAIN_ORIGIN = "https://vvvion.space";
export const MIRROR_ORIGIN = "https://rus.vvvion.space";

const SITE_HOSTS = new Set(["vvvion.space", "www.vvvion.space", "rus.vvvion.space"]);

export function siteHost(value: string | null | undefined): string {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/:\d+$/, "");
}

export function isSiteHost(value: string | null | undefined): boolean {
  return SITE_HOSTS.has(siteHost(value));
}

/** Canonical origin for a request host. The mirror keeps its own name. */
export function siteOrigin(value?: string | null): string {
  return siteHost(value) === MIRROR_HOST ? MIRROR_ORIGIN : MAIN_ORIGIN;
}

/**
 * Phase 2. Russia on the main site can move to the mirror.
 * Off unless explicitly enabled, so the copy can be checked first.
 * Never redirects the mirror onto itself and never uses ru.vvvion.space.
 */
export function mirrorRedirect(input: {
  enabled: boolean;
  country?: string | null;
  host?: string | null;
  path?: string | null;
}): string | null {
  if (!input.enabled) return null;
  const host = siteHost(input.host);
  if (host === MIRROR_HOST) return null;
  if (host !== MAIN_HOST && host !== "www.vvvion.space") return null;
  if ((input.country || "").trim().toUpperCase() !== "RU") return null;
  const path = input.path || "/";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("://")) return null;
  return `${MIRROR_ORIGIN}${path}`;
}
