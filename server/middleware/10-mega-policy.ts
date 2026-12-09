import { getSql } from "../../src/lib/db.ts";
import { megaDocumentPolicy } from "../../src/lib/social/mega-document-policy.ts";

type PolicyEvent = {
  url: URL;
  req: Pick<Request, "method" | "headers">;
  res: { headers: Headers };
};

let cached: { until: number; policy: Promise<string> } | undefined;

async function loadPolicy() {
  try {
    const sql = await getSql();
    const nodes = await sql<{ domain: string; port: number }>`
      select domain, agent_port as port from mega_nodes where status = 'ready'
      and tls_mode = 'letsencrypt' and domain_status = 'ok' and domain = tls_domain
      order by id limit 128
    `;
    return megaDocumentPolicy(nodes);
  } catch {
    return megaDocumentPolicy([]);
  }
}

export default async function megaPolicy(event: PolicyEvent, next: () => unknown) {
  const { pathname } = event.url;
  if ((event.req.method === "GET" || event.req.method === "HEAD") &&
      !pathname.startsWith("/api/") && !pathname.startsWith("/_serverFn/") &&
      (!/\.[a-z0-9]+$/i.test(pathname) || event.req.headers.get("accept")?.includes("text/html"))) {
    const now = Date.now();
    if (!cached || cached.until <= now) cached = { until: now + 20_000, policy: loadPolicy() };
    event.res.headers.set("content-security-policy", await cached.policy);
    event.res.headers.set("Reporting-Endpoints", 'vvvion-csp="/api/security/csp-report"');
  }
  return next();
}
