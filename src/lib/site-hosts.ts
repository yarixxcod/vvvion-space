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


export function mirrorRedirect(input: {
  enabled: boolean;
  country?: string | null;
  host?: string | null;
  path?: string | null;
  countries?: string;
}): string | null {
  if (!input.enabled) return null;
  const host = siteHost(input.host);
  if (host === MIRROR_HOST) return null;
  if (host !== MAIN_HOST && host !== "www.vvvion.space") return null;
  const country = input.country?.trim().toUpperCase();
  const countries = (input.countries ?? "RU,KZ,BY,AM,AZ,KG,TJ,UZ,MD,TM").toUpperCase().split(/\s*,\s*/);
  if (!country || !/^[A-Z]{2}$/.test(country) || !countries.includes(country)) return null;
  const path = input.path || "/";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("://")) return null;
  return `${MIRROR_ORIGIN}${path}`;
}
