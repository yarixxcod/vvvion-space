const path = "/api/security/csp-report";
const types = new Set(["application/csp-report", "application/reports+json"]);
const directives = new Set("base-uri child-src connect-src default-src font-src form-action frame-ancestors frame-src img-src manifest-src media-src object-src script-src script-src-attr script-src-elem style-src style-src-attr style-src-elem worker-src".split(" "));
let until = 0;
let accepted = 0;

export function summarizeCspReport(input: unknown) {
  const reports = Array.isArray(input) ? input.slice(0, 8) : [input];
  return reports.flatMap((entry) => {
    const report = entry?.type === "csp-violation" ? entry.body : entry?.["csp-report"];
    const directive = report?.effectiveDirective ?? report?.["effective-directive"];
    if (!directives.has(directive)) return [];
    const blocked = report.blockedURL ?? report["blocked-uri"];
    const source = blocked === "inline" || blocked === "eval" ? blocked : "other";
    return [{ directive, source }];
  });
}

async function readReport(req: Request) {
  const max = 16_384;
  if (!req.body || Number(req.headers.get("content-length")) > max) return undefined;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let raw = "";
  const timer = setTimeout(() => void reader.cancel().catch(() => {}), 2000);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(raw + decoder.decode());
      size += value.byteLength;
      if (size > max) { void reader.cancel().catch(() => {}); return undefined; }
      raw += decoder.decode(value, { stream: true });
    }
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

export default async function cspReport(event: { url: URL; req: Request }, next: () => unknown) {
  if (event.url.pathname !== path) return next();
  const reply = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  if (event.req.method !== "POST") return reply(405);
  if (!types.has(event.req.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "")) return reply(415);
  const now = Date.now();
  if (now >= until) { until = now + 60_000; accepted = 0; }
  if (accepted >= 90) return reply(429);
  accepted++;
  const input = await readReport(event.req);
  if (input === undefined) return reply(400);
  const entries = summarizeCspReport(input);
  if (entries.length) console.info("[csp-violation]", JSON.stringify(entries));
  return reply(204);
}
