import {
  mirrorContext, reserveMirrorNonce, verifyMirror,
} from "../../src/lib/mirror-identity.server.ts";
import {
  cookieValue, directMainHost, REGION_COOKIE, regionChoice, regionalDocument, regionalPage,
} from "../../src/lib/region-routing.ts";
import { oracleCountry } from "../../src/lib/oracle-geoip.server.ts";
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
  const oracleDb = process.env.ORACLE_GEOIP_DB;
  const directProduction = (Boolean(oracleDb) || process.env.VERCEL_ENV === "production") &&
    directMainHost(url.hostname);
  if (regionalEnabled && (officialMirror || directProduction) && regionalDocument(method, headers, url)) {
    const selected = regionChoice(url.searchParams.get("region"));
    const stored = regionChoice(cookieValue(headers.get("cookie"), REGION_COOKIE));
    const clean = new URL(url);
    clean.searchParams.delete("region");
    const target = clean.pathname + clean.search;
    if (selected === "mirror" && !identity && await mirrorReady()) {
      clean.searchParams.set("region", "mirror");
      return redirect(MIRROR_ORIGIN + clean.pathname + clean.search, selected);
    }
    if (!identity && directProduction && (!selected || selected === "auto") &&
        (selected === "auto" || stored !== "main") && process.env.GEO_REDIRECT_ENABLED === "true" &&
        (process.env.MIRROR_PROXY_SECRET?.length ?? 0) >= 32) {
      const destination = !selected && stored === "mirror" ? MIRROR_ORIGIN + target : mirrorRedirect({
        enabled: true,
        host: url.hostname,
        country: oracleDb ? await oracleCountry(headers, oracleDb) : headers.get("x-vercel-ip-country"),
        countries: process.env.REGIONAL_COUNTRIES,
        path: target,
      });
      if (destination && await mirrorReady()) {
        // Region cookies are host-only. An explicit reset must reach the
        // destination mirror too, so it can expire its own manual preference.
        if (selected === "auto") {
          const mirror = new URL(destination);
          mirror.searchParams.set("region", "auto");
          return redirect(mirror.href, selected, true);
        }
        return redirect(destination, selected, true);
      }
    }
    if (selected) return redirect(target, selected === "mirror" && !identity ? "auto" : selected);
  }

  const result = await mirrorContext.run(identity, next);
  // The same first-party document can return a location or content depending on
  // the browser, region and preference. Avoid serving old content before this gate.
  if (regionalEnabled && directProduction && !identity && method === "GET" &&
      regionalPage(url.pathname) && result instanceof Response && result.headers.get("content-type")?.includes("text/html")) {
    const outgoing = new Headers(result.headers);
    for (const [key, value] of Object.entries(NO_CACHE)) outgoing.set(key, value);
    return new Response(result.body, { status: result.status, statusText: result.statusText, headers: outgoing });
  }
  return result;
}
