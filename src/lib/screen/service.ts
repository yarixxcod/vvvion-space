import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { parseVideoLink, type ScreenProvider } from "@/lib/screen/parse";

const VIDEO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type ScreenCursor = { createdAt: string; id: string };

export type ScreenVideo = {
  id: string;
  provider: ScreenProvider;
  title: string;
  thumb: string;
  embedUrl: string;
  createdAt: string;
};

export const listScreen = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ScreenVideo[]> => {
    await assertActive(context.userId);
    const { readScreenPage, SCREEN_PAGE_SIZE } = await import("@/lib/screen/screen.server");
    return readScreenPage(null, SCREEN_PAGE_SIZE);
  });

export const listOlderScreen = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown): ScreenCursor => {
    const raw = input && typeof input === "object" ? (input as Partial<ScreenCursor>) : {};
    // PostgreSQL returns full fractional precision; do not round it via Date.toISOString().
    if (typeof raw.id !== "string" || !VIDEO_ID.test(raw.id) || typeof raw.createdAt !== "string"
      || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(raw.createdAt)
      || !Number.isFinite(Date.parse(raw.createdAt))) throw new Error("Неверная позиция списка роликов");
    return { id: raw.id, createdAt: raw.createdAt };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const { readScreenPage, SCREEN_PAGE_SIZE } = await import("@/lib/screen/screen.server");
    const rows = await readScreenPage(data, SCREEN_PAGE_SIZE + 1);
    return { rows: rows.slice(0, SCREEN_PAGE_SIZE), hasMore: rows.length > SCREEN_PAGE_SIZE };
  });

export const getScreen = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = typeof input === "string" ? input : input && typeof input === "object" ? (input as { id?: unknown }).id : "";
    const id = typeof raw === "string" ? raw : "";
    if (!VIDEO_ID.test(id)) throw new Error("Ролик не найден");
    return id;
  })
  .handler(async ({ context, data }): Promise<ScreenVideo | null> => {
    await assertActive(context.userId);
    return (await import("@/lib/screen/screen.server")).screenVideo(data);
  });

export const addScreenVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { url?: unknown }).url : input;
    const url = typeof raw === "string" ? raw.trim() : "";
    const parsed = parseVideoLink(url);
    if (!parsed) throw new Error("Нужна ссылка YouTube, Rutube или VK Видео");
    return parsed;
  })
  .handler(async ({ context, data }): Promise<ScreenVideo> => {
    return (await import("@/lib/screen/screen.server")).addVideo(context.userId, data);
  });

export const removeScreenVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const id = typeof input === "string" ? input : input && typeof input === "object" ? (input as { id?: unknown }).id : "";
    if (typeof id !== "string" || !VIDEO_ID.test(id)) throw new Error("Ролик не найден");
    return id;
  })
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    return (await import("@/lib/screen/screen.server")).dropVideo(context.userId, data);
  });
