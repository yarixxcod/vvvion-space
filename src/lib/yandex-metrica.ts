import { androidUserAgent, desktopUserAgent } from "./desktop-shell.ts";
import { MAIN_HOST, MAIN_ORIGIN } from "./site-hosts.ts";

export const METRICA_FRAME_PATH = "/api/analytics/metrica-frame";
export const METRICA_CONSENT_KEY = "vvvion.analytics-consent.v1";

const publicPaths = ["/about", "/ai-bench", "/legal"] as const;
export type MetricaPage = typeof publicPaths[number];

/** Do not expand this allowlist to app routes, auth or shared links. */
export function metricaPage(path: string | null): MetricaPage | undefined {
  return publicPaths.find((publicPath) => path === publicPath);
}

export function metricaCounterId(value: string | undefined): number | undefined {
  if (!value || !/^[1-9][0-9]{0,9}$/.test(value)) return undefined;
  const id = Number(value);
  return id <= 0xffffffff ? id : undefined;
}

export function metricaHost(host: string, ua: string): boolean {
  return host === MAIN_HOST && !androidUserAgent(ua) && !desktopUserAgent(ua);
}

export function metricaFrameUrl(origin: string, path: string, consent: string | null): string | undefined {
  const page = metricaPage(path);
  if (origin !== MAIN_ORIGIN || consent !== "allow" || !page) return undefined;
  return METRICA_FRAME_PATH + "?page=" + encodeURIComponent(page);
}
