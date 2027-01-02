import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { ChartSong } from "./charts.server";
import type { ListSong } from "./list-core";
import type { NowAnswer } from "./now.server";
import type { NowAsk, NowState } from "./now-core";

export type { ChartSong };
export type NowReport = { device: string; close?: boolean; name?: string; playing?: boolean; wave?: boolean; begin?: boolean; index?: number; at?: number; length?: number; mark?: string; items?: ListSong[] };

const word = (value: unknown, size: number) => (typeof value === "string" ? value.slice(0, size) : "");
export const musicNow = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: { by?: string; mark?: string } | undefined) => ({ by: word(input?.by, 64), mark: word(input?.mark, 40) }))
  .handler(async ({ context, data }): Promise<(NowState & { same?: boolean }) | null> => {
    await assertActive(context.userId);
    return (await import("./now.server")).nowOf(context.userId, data);
  });
export const askMusicNow = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: NowAsk) => ({ ...input })).handler(async ({ context, data }): Promise<{ ok: boolean }> => {
  await assertActive(context.userId);
  return (await import("./now.server")).askNow(context.userId, data);
});

/** "close": the player was closed here. Otherwise a report of what plays; the server checks every field again. */
export const tellMusicNow = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: NowReport) => ({ ...input })).handler(async ({ context, data }): Promise<NowAnswer> => {
  await assertActive(context.userId);
  const { dropNow, tellNow } = await import("./now.server");
  if (data.close === true) { await dropNow(context.userId, data.device); return { taken: null, need: false }; }
  return tellNow(context.userId, data);
});

export const musicWave = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<ListSong[]> => {
  await assertActive(context.userId);
  return (await import("./now.server")).waveSongs(context.userId);
});

/** The one search: uploaded songs and, for the person who has connected it, the big catalogue. */
export const musicFind = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: string) => word(input, 120)).handler(async ({ context, data }) => {
  await assertActive(context.userId);
  return (await import("./catalogs.server")).findMusic(context.userId, data);
});

export const musicTop = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ week: ChartSong[]; all: ChartSong[] }> => {
  await assertActive(context.userId);
  return (await import("./charts.server")).musicCharts();
});

export const musicRecent = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<ListSong[]> => {
  await assertActive(context.userId);
  return (await import("./now.server")).recentSongs(context.userId);
});
