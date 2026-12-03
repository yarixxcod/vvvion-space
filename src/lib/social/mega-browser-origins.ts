import { MAIN_ORIGIN, MIRROR_ORIGIN } from "../site-hosts.ts";

export const MEGA_BROWSER_ORIGINS = [MAIN_ORIGIN, "https://www.vvvion.space", MIRROR_ORIGIN] as const;

export function megaBrowserOrigin(origin: string | null): boolean {
  return MEGA_BROWSER_ORIGINS.some((allowed) => origin === allowed);
}
