import { createFileRoute } from "@tanstack/react-router";

/** A track of the catalogue: anyone with an account may listen, whoever keeps the file. */
async function listen({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const [{ giveMega, requireUser }, { catalogSource, trackCard }, { megaDownloadMeta, readMegaDownload }, { DISK_ID }] = await Promise.all([
    import("@/lib/social/mega-http"), import("@/lib/music/catalog.server"), import("@/lib/social/mega"), import("@/lib/social/disk-path"),
  ]);
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const missing = () => Response.json({ message: "Трек не найден" }, { status: 404, headers: { "cache-control": "no-store" } });
  const found = DISK_ID.test(params.id) ? await catalogSource(params.id) : null;
  if (!found) return missing();
  if (new URL(request.url).searchParams.get("info") === "1") return Response.json(await trackCard(params.id), { headers: { "cache-control": "private, no-store" } });
  try {
    if (found.stored) return (await import("@/lib/music/song-store.server")).giveSong(request, { id: params.id, name: found.file, mime: found.mime, size: found.stored });
    const owner = found.owner;
    if (!owner) return missing();
    return await giveMega(request, params.id, await megaDownloadMeta(owner, params.id, false), (asked) => readMegaDownload(owner, params.id, asked));
  } catch { return missing(); }
}

/** One part of a song an administrator uploads to the catalogue. */
async function put({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const [{ requireUser }, { assertAdmin }, { partSize, SONG_MAX, songParts }, { putPart }, { catalogHas }] = await Promise.all([
    import("@/lib/social/mega-http"), import("@/lib/social/access"), import("@/lib/music/song-parts"), import("@/lib/music/song-store.server"), import("@/lib/music/catalog.server"),
  ]);
  const say = (status: number, message: string) => Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  try { await assertAdmin(user); } catch { return say(403, "Только для администраторов"); }
  const query = new URL(request.url).searchParams, index = Number(query.get("part") ?? "x"), size = Number(query.get("size") ?? "x");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(params.id) || !Number.isSafeInteger(size) || size < 1 || size > SONG_MAX || !Number.isInteger(index) || index < 0 || index >= songParts(size)
    || request.headers.get("content-type") !== "application/octet-stream" || Number(request.headers.get("content-length")) !== partSize(size, index)) return say(400, "Часть файла не принята");
  if (await catalogHas(params.id)) return say(409, "Такой трек уже есть");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength !== partSize(size, index)) return say(400, "Часть файла не принята");
  try { await putPart(params.id, index, bytes); } catch (error) { console.warn("[music] upload", error instanceof Error ? error.name : "error"); return say(503, "Хранилище не ответило, попробуйте ещё раз"); }
  return Response.json({ ok: true });
}

export const Route = createFileRoute("/api/music/$id")({ server: { handlers: { GET: listen, HEAD: listen, PUT: put } } });
