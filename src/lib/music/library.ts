import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { Library } from "./library-core";
import type { CardSong } from "./library.server";
import type { ListSong } from "./list-core";

export type ArtistCard = { key: string; title: string; text: string; url: string; image: string; photo: string; genres: string[]; fans: number; albums: number; /** The heart on the card. */ liked: boolean; /** The music of VVVion first, then what the person has. */ songs: CardSong[]; /** How many at the end are their own. */ mine: number; line: string; agent: boolean; agentBy: "auto" | "yes" | "no" };

const plain = (input: unknown) => (input && typeof input === "object" ? { ...(input as Record<string, unknown>) } : {}) as { artist?: string; album?: string; mix?: string };

export const musicLibrary = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<Library> => {
  await assertActive(context.userId);
  return (await import("./library.server")).libraryOf(context.userId);
});

export const scanMusic = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ left: number; total: number }> => {
  await assertActive(context.userId);
  return (await import("./library.server")).scanLibrary(context.userId);
});

export const musicLibrarySongs = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(plain).handler(async ({ context, data }): Promise<ListSong[]> => {
  await assertActive(context.userId);
  const { libraryPick, librarySongs } = await import("./library.server");
  return librarySongs(context.userId, libraryPick(data));
});

export const musicArtist = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: unknown) => {
  const row = (input && typeof input === "object" ? input : { name: input }) as { name?: unknown; lang?: unknown };
  const name = typeof row.name === "string" ? row.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (name.length < 2) throw new Error("Имя слишком короткое");
  return { name, lang: row.lang === "en" || row.lang === "kk" ? row.lang : "ru" } as const;
}).handler(async ({ context, data }): Promise<ArtistCard> => {
  await assertActive(context.userId);
  return (await import("./library.server")).artistOf(context.userId, data.name, data.lang);
});

export const likeMusicArtist = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: unknown) => {
  const row = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return { name: typeof row.name === "string" ? row.name.slice(0, 120) : "", on: row.on === true };
}).handler(async ({ context, data }): Promise<{ liked: boolean }> => {
  await assertActive(context.userId);
  return (await import("./library.server")).likeArtist(context.userId, data.name, data.on);
});
