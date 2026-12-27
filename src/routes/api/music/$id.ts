import { createFileRoute } from "@tanstack/react-router";

/** A track of the catalogue: anyone with an account may listen, whoever keeps the file. */
async function listen({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const [{ giveMega, requireUser }, { catalogOwner }, { megaDownloadMeta, readMegaDownload }, { DISK_ID }] = await Promise.all([
    import("@/lib/social/mega-http"), import("@/lib/music/catalog.server"), import("@/lib/social/mega"), import("@/lib/social/disk-path"),
  ]);
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const missing = () => Response.json({ message: "Трек не найден" }, { status: 404, headers: { "cache-control": "no-store" } });
  const owner = DISK_ID.test(params.id) ? await catalogOwner(params.id) : null;
  if (!owner) return missing();
  try {
    return await giveMega(request, params.id, await megaDownloadMeta(owner, params.id, false), (asked) => readMegaDownload(owner, params.id, asked));
  } catch { return missing(); }
}

export const Route = createFileRoute("/api/music/$id")({ server: { handlers: { GET: listen, HEAD: listen } } });
