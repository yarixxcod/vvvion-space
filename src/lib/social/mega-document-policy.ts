import { TONES_ORIGIN } from "../notification-tones.ts";
import { RADIO_HOSTS } from "../radio/stations.ts";
import { agentPortOk } from "./mega-plan.ts";

export function megaDocumentPolicy(nodes: readonly { domain: string; port: number }[]): string {
  const allowed = [...new Set(nodes.flatMap(({ domain, port }) => {
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(domain) || !agentPortOk(port)) return [];
    return [`https://${domain}:${port}`];
  }))].sort();
  const extra = allowed.length ? " " + allowed.join(" ") : "";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'self' blob:",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    `media-src 'self' blob: data: ${RADIO_HOSTS.join(" ")}${extra}`,
    `connect-src 'self' https://speed.cloudflare.com ${TONES_ORIGIN}${extra}`,
    "worker-src 'self' blob:",
    "report-uri /api/security/csp-report",
    "report-to vvvion-csp",
    "manifest-src 'self'",
    `frame-src 'self' blob: https://www.youtube-nocookie.com https://www.youtube.com https://rutube.ru https://vk.com https://vkvideo.ru${extra}`,
  ].join("; ");
}
