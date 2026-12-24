/** Safety headers for pages. A value that Caddy or the page itself sets is left alone. */
const PAGE = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(self), microphone=(self), geolocation=(), payment=()",
};

export default async function pageHeaders(_event: unknown, next: () => unknown): Promise<unknown> {
  const result = await next();
  if (!(result instanceof Response) || !result.headers.get("content-type")?.includes("text/html")) return result;
  const missing = Object.entries(PAGE).filter(([name]) => !result.headers.has(name));
  if (!missing.length) return result;
  const headers = new Headers(result.headers);
  for (const [name, value] of missing) headers.set(name, value);
  return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
}
