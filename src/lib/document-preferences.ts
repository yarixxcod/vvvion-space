import { createIsomorphicFn } from "@tanstack/react-start";
import { cookieValue, directMainHost, REGION_COOKIE, regionChoice } from "./region-routing";
import { normalizeLang } from "./i18n";
import { androidUserAgent, desktopUserAgent } from "./desktop-shell";
import { MIRROR_HOST, siteHost } from "./site-hosts";

export type RegionPreference = NonNullable<ReturnType<typeof regionChoice>>;

function defaults(host: string, cookie: string | null, ua: string, regional: boolean, regionPreference: RegionPreference) {
  const native = androidUserAgent(ua) || desktopUserAgent(ua);
  const main = directMainHost(host);
  return {
    defaultLang: regional && main && !native ? ("en" as const) : ("ru" as const),
    savedLang: normalizeLang(cookieValue(cookie, "vvvion_lang")),
    regional: regional && !native,
    regionPreference,
    isMirrorHost: siteHost(host) === MIRROR_HOST,
  };
}

export const documentPreferences = createIsomorphicFn()
  .server(async () => {
    const [{ getRequest }, { mirrorContext }] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("./mirror-identity.server"),
    ]);
    const request = getRequest();
    const host = mirrorContext.getStore()?.host ?? new URL(request.url).hostname;
    const cookie = request.headers.get("cookie");
    return defaults(host, cookie, request.headers.get("user-agent") || "",
      process.env.REGIONAL_MIRROR_ENABLED === "true", regionChoice(cookieValue(cookie, REGION_COOKIE)) ?? "auto");
  })
  .client(() => defaults(location.hostname, document.cookie, navigator.userAgent,
    document.documentElement.dataset.regional === "true",
    regionChoice(document.documentElement.dataset.regionPreference) ?? "auto"));
