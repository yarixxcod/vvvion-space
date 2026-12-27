import { clientAddress } from "@/lib/mirror-identity.server";
import { publicFetch } from "@/lib/security/net-guard";
import { previewMetadata, type LinkPreview } from "@/lib/link-preview-meta";
import { chatTarget } from "@/lib/chat-links";
const cache = new Map<string, { at: number; value: LinkPreview }>();
const pending = new Map<string, Promise<LinkPreview>>();
const buckets = new Map<string, { at: number; n: number }>();
async function bounded(response: Response, limit: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw Error("too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
export async function handleLinkPreview(request: Request): Promise<Response> {
  const json = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" },
    });
  const params = new URL(request.url).searchParams;
  const raw = params.get("url") || params.get("image") || "";
  const target = chatTarget(raw);
  if (!target || !target.url.startsWith("https:") || target.internal)
    return json({ ok: false }, 400);
  const ip = clientAddress(request, "local").slice(0, 80),
    now = Date.now();
  // A page of podcasts or a chat shows many pictures at once; whole pages are read rarely.
  const picture = params.has("image"),
    key = `${picture ? "image" : "page"}:${ip}`;
  if (buckets.size > 3000) buckets.clear();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.at > 60000) buckets.set(key, { at: now, n: 1 });
  else if (++bucket.n > (picture ? 200 : 40)) return json({ ok: false }, 429);
  try {
    if (picture) {
      const res = await publicFetch(
        target.url,
        {
          signal: AbortSignal.timeout(6000),
          headers: { accept: "image/avif,image/webp,image/png,image/jpeg", "user-agent": "VVVion-LinkPreview/1.0 (https://vvvion.space)" },
        },
        { hops: 2, timeoutMs: 6000 },
      );
      const type = res.headers.get("content-type")?.split(";")[0] || "";
      if (
        !res.ok ||
        !["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(type)
      ) {
        await res.body?.cancel();
        return json({ ok: false }, 404);
      }
      const bytes = await bounded(res, 2_000_000);
      return new Response(bytes as BodyInit, {
        headers: {
          "content-type": type,
          "cache-control": "public, max-age=3600",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    }
    const hit = cache.get(target.url);
    if (hit && now - hit.at < 600000) return json(hit.value);
    let job = pending.get(target.url);
    if (!job) {
      if (pending.size >= 20) return json({ ok: false }, 429);
      job = (async () => {
        // Resolve relative OG images against the final URL. Every redirect is pinned by publicFetch.
        let source = target.url;
        const signal = AbortSignal.timeout(6500);
        let res: Response;
        for (let hop = 0; ; hop++) {
          res = await publicFetch(
            source,
            { signal, headers: { accept: "text/html", "user-agent": "VVVion-LinkPreview/1.0" } },
            { hops: 0, timeoutMs: 6000 },
          );
          if (res.status < 300 || res.status >= 400) break;
          const next = res.headers.get("location");
          await res.body?.cancel();
          if (!next || hop >= 2) throw Error("too many redirects");
          source = new URL(next, source).href;
        }
        if (!res.ok || !res.headers.get("content-type")?.includes("text/html")) {
          await res.body?.cancel();
          throw Error("not html");
        }
        const value = previewMetadata(new TextDecoder().decode(await bounded(res, 350000)), source);
        if (cache.size >= 256) cache.delete(cache.keys().next().value!);
        cache.set(target.url, { at: Date.now(), value });
        return value;
      })();
      pending.set(target.url, job);
      void job.finally(() => pending.delete(target.url)).catch(() => {});
    }
    return json(await job);
  } catch {
    return json({ ok: false }, 404);
  }
}
