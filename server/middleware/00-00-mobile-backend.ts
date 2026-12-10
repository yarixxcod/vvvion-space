import { backendRouteAllowed, isBackendHost, isBackendRequest, secureBackendTransport, MOBILE_BACKEND_HOST } from "../../src/lib/mobile/backend-host.ts";

export default function mobileBackend(event: { url: URL; req: Request; res: { headers: Headers } }, next: () => unknown) {
  if (!isBackendHost(event.url.hostname) && !isBackendRequest(event.req)) return next();
  const ok = secureBackendTransport(event.req);
  if (!ok || !backendRouteAllowed(event.url.pathname, event.req.method)) {
    const status = ok ? 404 : 403;
    const headers = {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
    };
    return new Response(event.req.method === "HEAD" ? null :
      JSON.stringify({ code: ok ? "not_found" : "forbidden" }), { status, headers });
  }
  event.res.headers.set("X-VVVion-Mobile-Host", MOBILE_BACKEND_HOST);
  // Do not set CORS here: browser clients continue using their same-origin API.
  return next();
}
