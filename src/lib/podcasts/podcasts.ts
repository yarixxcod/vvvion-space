import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

const word = (size: number) => (value: unknown) => (typeof value === "string" ? value.slice(0, size) : "");

export const myPodcasts = createServerFn({ method: "GET" }).middleware([authMiddleware])
  .handler(async ({ context }) => (await import("./podcasts.server")).podcastsOf(context.userId));
export const listEpisodes = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(word(64))
  .handler(async ({ context, data }) => (await import("./podcasts.server")).podcastEpisodes(context.userId, data));
export const addPodcast = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(word(1_500))
  .handler(async ({ context, data }) => (await import("./podcasts.server")).subscribe(context.userId, data));
export const dropPodcast = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(word(64))
  .handler(async ({ context, data }) => (await import("./podcasts.server")).unsubscribe(context.userId, data));
export const searchPodcasts = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator(word(100))
  .handler(async ({ context, data }) => (await import("./podcasts.server")).findPodcasts(context.userId, data));
export const digestEpisode = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { id?: unknown; lang?: unknown };
    return { id: word(64)(raw.id), lang: raw.lang === "en" || raw.lang === "kk" ? raw.lang : "ru" } as const;
  })
  .handler(async ({ context, data }) => (await import("./podcasts.server")).episodeDigest(context.userId, data.id, data.lang));
