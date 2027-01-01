import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import type { Catalog, CatalogList, CatalogTrack, OwnFile } from "./catalog.server";
import type { ListSong } from "./list-core";

export type { Catalog, CatalogList, CatalogTrack, OwnFile };
const plain = (input: unknown) => (input && typeof input === "object" ? { ...(input as Record<string, unknown>) } : {}) as Record<string, string>;

/** The music of VVVion for everyone. "admin" only shows the tools; every change is checked again on the server. */
export const musicCatalog = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<Catalog & { admin: boolean }> => {
  const access = await assertActive(context.userId);
  return { ...(await (await import("./catalog.server")).catalogOf()), admin: access.role === "admin" };
});

export const musicCatalogSongs = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(plain).handler(async ({ context, data }): Promise<ListSong[]> => {
  await assertActive(context.userId);
  const { catalogPick, catalogSongs } = await import("./catalog.server");
  return catalogSongs(catalogPick(data));
});

export const musicCatalogDesk = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ tracks: CatalogTrack[]; own: OwnFile[] }> => {
  await assertAdmin(context.userId);
  const { catalogTracks, ownMusic } = await import("./catalog.server");
  const [tracks, own] = await Promise.all([catalogTracks(), ownMusic(context.userId)]);
  return { tracks, own };
});

type Change =
  | { op: "add"; ids: string[]; list?: string } | { op: "add-uploaded"; id: string; name: string; size: number; mime: string; list?: string } | { op: "track"; id: string; title: string; artist: string; album: string; genre: string; cover?: string } | { op: "drop"; ids: string[] }
  | { op: "list"; id?: string; name: string; about: string; cover?: string } | { op: "list-drop"; id: string } | { op: "list-put" | "list-take"; id: string; ids: string[] }
  | { op: "artist"; key?: string; title: string; about: string; genres: string; photo?: string; agent?: "auto" | "yes" | "no" } | { op: "artist-reset"; key: string };

/** Everything an administrator changes in the catalogue. */
export const changeMusicCatalog = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: Change) => { const row = plain(input) as unknown as Change & Record<string, unknown>; if (typeof row.op !== "string") throw new Error("Нечего изменить"); return row; })
  .handler(async ({ context, data }): Promise<{ id: string; added: number }> => {
    await assertAdmin(context.userId);
    const desk = await import("./catalog.server");
    const row = data as unknown as Record<string, unknown>;
    let id = "", added = 0;
    switch (data.op) {
      case "add": added = await desk.addTracks(context.userId, desk.entryIds(row.ids), typeof row.list === "string" ? row.list : ""); break;
      case "add-uploaded": added = await desk.addUploaded(row); break;
      case "track": await desk.editTrack(desk.entryIds([row.id])[0]!, row); break;
      case "drop": await desk.dropTracks(desk.entryIds(row.ids)); break;
      case "list": id = await desk.saveList(row); break;
      case "list-drop": await desk.dropList(row.id); break;
      case "list-put": await desk.putInList(row.id, desk.entryIds(row.ids)); break;
      case "list-take": await desk.takeFromList(row.id, desk.entryIds(row.ids)); break;
      case "artist": id = await desk.saveArtist(row); break;
      case "artist-reset": await desk.resetArtist(row.key); break;
      default: throw new Error("Нечего изменить");
    }
    return { id, added };
  });
