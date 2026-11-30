import {
  mirrorContext, reserveMirrorNonce, verifyMirror,
} from "../../src/lib/mirror-identity.server.ts";
import {
  cookieValue, directMainHost, REGION_COOKIE, regionChoice, regionalDocument,
} from "../../src/lib/region-routing.ts";
import { MIRROR_HOST, MIRROR_ORIGIN, mirrorRedirect } from "../../src/lib/site-hosts.ts";

interface IncomingEvent {
  url: URL;
  req: { method: string; headers: Headers };
}

const READINESS_PATH = "/api/mirror/ready";
const READINESS_QUERY = "?probe=mirror%2F1%2B&check=1&check=2";
const NO_CACHE = { "cache-control": "private, no-store", "vercel-cdn-cache-control": "no-store" };
let readiness: { expires: number; result: Promise<boolean> } | undefined;

function mirrorReady(): Promise<boolean> {
  const now = Date.now();
  if (readiness && readiness.expires > now) return readiness.result;
  const result = fetch(MIRROR_ORIGIN + "/__mirror_ready", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4_500),
  }).then((response) => response.status === 204).catch(() => false);
  readiness = { expires: now + 30_000, result };
  return result;
}

function redirect(location: string, preference?: "main" | "mirror" | "auto", geo = false) {
  const headers = new Headers({ ...NO_CACHE, location });
  if (geo) headers.set("x-vvvion-geo-redirect", "1");
  if (preference) {
    const maxAge = preference === "auto" ? 0 : 31_536_000;
    headers.set("set-cookie", `${REGION_COOKIE}=${preference}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`);
  }
  return new Response(null, { status: 307, headers });
}

export default async function regionalMirror(event: IncomingEvent, next: () => unknown) {
  const { url, req } = event;
  const { headers, method } = req;
  const identity = verifyMirror(req, url);
  const regionalEnabled = process.env.REGIONAL_MIRROR_ENABLED === "true";
  if (url.pathname === READINESS_PATH) {
    const ready = regionalEnabled && identity && method === "GET" && url.search === READINESS_QUERY;
    return new Response(null, { status: ready ? 204 : 503, headers: NO_CACHE });
  }
  if (identity && !["GET", "HEAD", "OPTIONS"].includes(method) && !reserveMirrorNonce(identity)) {
    return new Response(null, { status: 409, headers: NO_CACHE });
  }

  const officialMirror = identity?.host === MIRROR_HOST;
  const directProduction = process.env.VERCEL_ENV === "production" && directMainHost(url.hostname);
  if (regionalEnabled && (officialMirror || directProduction) && regionalDocument(method, headers, url)) {
    const selected = regionChoice(url.searchParams.get("region"));
    const stored = regionChoice(cookieValue(headers.get("cookie"), REGION_COOKIE));
    if (selected && (!identity || officialMirror)) {
      const clean = new URL(url);
      clean.searchParams.delete("region");
      if (!identity && selected === "mirror" && await mirrorReady()) {
        clean.searchParams.set("region", "mirror");
        return redirect(MIRROR_ORIGIN + clean.pathname + clean.search, selected);
      }
      return redirect(clean.pathname + clean.search, selected === "mirror" && !identity ? "auto" : selected);
    }
    if (!identity && directProduction && stored !== "main" &&
        process.env.GEO_REDIRECT_ENABLED === "true" && (process.env.MIRROR_PROXY_SECRET?.length ?? 0) >= 32) {
      const destination = stored === "mirror" ? MIRROR_ORIGIN + url.pathname + url.search : mirrorRedirect({
        enabled: true,
        host: url.hostname,
        country: headers.get("x-vercel-ip-country"),
        countries: process.env.REGIONAL_COUNTRIES,
        path: url.pathname + url.search,
      });
      if (destination && await mirrorReady()) return redirect(destination, undefined, true);
    }
  }
  return mirrorContext.run(identity, next);
}
