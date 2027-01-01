import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { DjMix } from "./dj.server";

export const musicMix = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: { wish: string; lang: string }) => ({ ...input })).handler(async ({ context, data }): Promise<DjMix> => {
  await assertActive(context.userId);
  return (await import("./dj.server")).djMix(context.userId, data);
});
export const musicMeaning = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: { track: string; artist: string; album: string; duration: number; lang: string }) => ({ ...input })).handler(async ({ context, data }): Promise<{ text: string }> => {
  await assertActive(context.userId);
  return (await import("./dj.server")).songMeaning(context.userId, data);
});
