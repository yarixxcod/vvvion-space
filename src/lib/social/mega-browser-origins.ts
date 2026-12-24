import { MAIN_ORIGIN, MIRROR_ORIGIN } from "../site-hosts.ts";

export const MEGA_BROWSER_ORIGINS = [MAIN_ORIGIN, "https://www.vvvion.space", MIRROR_ORIGIN] as const;

export function megaBrowserOrigin(origin: string | null): boolean {
  return MEGA_BROWSER_ORIGINS.some((allowed) => origin === allowed);
}

/** The address the browser sees. Caddy ends TLS, so behind it the request itself says "http". It only
 *  chooses between a direct link and the relay: the signed link is made after the usual access check. */
export function megaPageOrigin(request: Request): string {
  const url = new URL(request.url);
  return request.headers.get("x-forwarded-proto") === "https" ? `https://${url.host}` : url.origin;
}
