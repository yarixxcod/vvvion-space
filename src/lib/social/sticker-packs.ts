import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

const row = (input: unknown) => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});
const OPS = ["rename", "delete", "drop-sticker", "add", "remove"] as const;

export const myStickerPacks = createServerFn({ method: "GET" }).middleware([authMiddleware])
  .handler(async ({ context }) => (await import("./sticker-packs.server")).packsOf(context.userId));
export const stickerPackOf = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((id: unknown) => String(id))
  .handler(async ({ context, data }) => (await import("./sticker-packs.server")).packOfSticker(context.userId, data));
export const createStickerPack = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((title: unknown) => String(title).slice(0, 200))
  .handler(async ({ context, data }) => (await import("./sticker-packs.server")).makePack(context.userId, data));
export const changeStickerPack = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = row(input);
    const op = OPS.find((item) => item === raw.op);
    if (!op) throw new Error("Нечего изменить");
    return { op, id: String(raw.id), title: typeof raw.title === "string" ? raw.title : "", stickerId: typeof raw.stickerId === "string" ? raw.stickerId : "" };
  })
  .handler(async ({ context, data }) => (await import("./sticker-packs.server")).changePack(context.userId, data));
export const addPackSticker = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = row(input);
    if (typeof raw.data !== "string" || raw.data.length > 720_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw.data)) throw new Error("Стикер больше 512 КБ");
    return { id: String(raw.id), data: raw.data };
  })
  .handler(async ({ context, data }) => (await import("./sticker-packs.server")).putSticker(context.userId, data.id, new Uint8Array(Buffer.from(data.data, "base64"))));
