import { createIsomorphicFn } from "@tanstack/react-start";
import { cookieValue, directMainHost } from "./region-routing";
import { normalizeLang } from "./i18n";
import { androidUserAgent, desktopUserAgent } from "./desktop-shell";

function defaults(host: string, cookie: string | null, ua: string, regional: boolean) {
  const native = androidUserAgent(ua) || desktopUserAgent(ua);
  const main = directMainHost(host);
  return {
    defaultLang: regional && main && !native ? ("en" as const) : ("ru" as const),
    savedLang: normalizeLang(cookieValue(cookie, "vvvion_lang")),
    regional: regional && !native,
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
    return defaults(host, request.headers.get("cookie"), request.headers.get("user-agent") || "",
      process.env.REGIONAL_MIRROR_ENABLED === "true");
  })
  .client(() => defaults(location.hostname, document.cookie, navigator.userAgent,
    document.documentElement.dataset.regional === "true"));
