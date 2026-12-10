import { randomBytes } from "node:crypto";
import { METRICA_FRAME_PATH, metricaCounterId, metricaHost, metricaPage } from "./yandex-metrica.ts";
import { MAIN_ORIGIN } from "./site-hosts.ts";

const tagHost = "https://mc.yandex.ru";
// The official tag selects .com or .ru as its collector. Both are on its CSP list.
const collectors = tagHost + " https://mc.yandex.com";
const noCache = { "cache-control": "private, no-store", "vercel-cdn-cache-control": "no-store" };

export function metricaFrame({ url, req }: { url: URL; req: Pick<Request, "method" | "headers"> },
  rawId: string | undefined, mirrored: boolean): Response {
  const { headers } = req;
  const counter = metricaCounterId(rawId);
  const page = metricaPage(url.searchParams.get("page"));
  const denied = () => new Response(null, { status: 404, headers: noCache });
  if (url.pathname !== METRICA_FRAME_PATH || mirrored || !counter || !page ||
      url.search !== "?page=" + encodeURIComponent(page) || req.method !== "GET" ||
      !metricaHost(url.hostname, headers.get("user-agent") || "") ||
      headers.get("sec-fetch-dest") !== "iframe" || headers.get("sec-fetch-mode") !== "navigate" ||
      headers.get("sec-fetch-site") !== "same-origin") return denied();

  // Separate opaque browser origin: the provider cannot inspect the VVVion
  // parent DOM/cookies. Its subresource and fetch destinations are constrained.
  // No external code is added to the application CSP or loaded without opt-in.
  const nonce = randomBytes(18).toString("base64url");
  // In browsers that reject credentialed CORS from an opaque origin, the
  // official tag falls back to JSONP on this exact tag ID. Never allow an
  // arbitrary script host/path, or give the frame the same-origin capability.
  const watchScripts = collectors.split(" ").map((host) => host + "/watch/" + counter).join(" ");
  const csp = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'", "sandbox allow-scripts",
    "frame-src 'none'", "frame-ancestors " + MAIN_ORIGIN,
    "script-src 'nonce-" + nonce + "' " + tagHost + "/metrika/tag.js " + watchScripts,
    "connect-src " + collectors, "img-src " + collectors,
  ].join("; ");
  const config = {
    childIframe: false, clickmap: false, trackLinks: false, trackHash: false, webvisor: false,
    ecommerce: false, disableYtm: true, accurateTrackBounce: false, sendTitle: false, defer: true,
  };
  // Both values serialized below come from a fixed literal allowlist or a validated number.
  // The provider sees the synthetic public-page URL, not the SPA location or document title.
  const script = `window.ym=function(){(ym.a=ym.a||[]).push(arguments)};
ym.l=Date.now();
ym(${counter},"init",${JSON.stringify(config)});
ym(${counter},"hit",${JSON.stringify(MAIN_ORIGIN + page)});
var tag=document.createElement("script");
tag.async=true;
tag.src=${JSON.stringify(tagHost + "/metrika/tag.js")};
tag.referrerPolicy="no-referrer";
document.head.appendChild(tag);`;
  return new Response(`<!doctype html><html><head><meta charset="utf-8"></head><body><script nonce="${nonce}">${script}</script></body></html>`, {
    headers: {
      ...noCache,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp,
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "SAMEORIGIN",
      "x-robots-tag": "noindex, nofollow",
      "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
    },
  });
}
