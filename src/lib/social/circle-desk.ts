import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { DESK_TABS, type DeskTab } from "./circle-desk-core";

const ID = /^[^\s"'<>]{1,128}$/;
export function deskId(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("Объект не найден");
  return value;
}
export function shelfInput(input: unknown) {
  const raw = (input ?? {}) as { roomId?: unknown; tab?: unknown; before?: unknown };
  const tab = DESK_TABS.find((item) => item === raw.tab) ?? ("files" satisfies DeskTab);
  const before = typeof raw.before === "string" && raw.before.length < 48 && Number.isFinite(Date.parse(raw.before)) ? raw.before : null;
  return { roomId: deskId(raw.roomId), tab, before };
}
const ALL_TABS = ["files", "media", "music", "voice"] as const;
export type AllTab = (typeof ALL_TABS)[number];
export function filesInput(input: unknown) {
  const raw = (input ?? {}) as { tab?: unknown; before?: unknown; query?: unknown };
  const before = typeof raw.before === "string" && raw.before.length < 48 && Number.isFinite(Date.parse(raw.before)) ? raw.before : null;
  return { tab: ALL_TABS.find((item) => item === raw.tab) ?? ("media" satisfies AllTab), before, query: typeof raw.query === "string" ? raw.query.trim().slice(0, 80) : "" };
}
export function askInput(input: unknown) {
  const raw = (input ?? {}) as { roomId?: unknown; question?: unknown; lang?: unknown; model?: unknown };
  return {
    roomId: deskId(raw.roomId),
    question: typeof raw.question === "string" ? raw.question.trim().slice(0, 1_500) : "",
    lang: raw.lang === "en" || raw.lang === "kk" ? raw.lang : "ru",
    model: typeof raw.model === "string" ? raw.model.slice(0, 120) : "",
  } as const;
}

export const readRoomShelf = createServerFn({ method: "POST" })
  .middleware([authMiddleware]).validator(shelfInput)
  .handler(async ({ context, data }) => (await import("./circle-desk.server")).roomShelf(context.userId, data));

/** Files of every chat of the person, newest first. */
export const readAllFiles = createServerFn({ method: "POST" })
  .middleware([authMiddleware]).validator(filesInput)
  .handler(async ({ context, data }) => (await import("./circle-desk.server")).allFiles(context.userId, data));

export const peekCircleFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware]).validator(deskId)
  .handler(async ({ context, data }) => (await import("./circle-desk.server")).peekRoomFile(context.userId, data));

export const askCircleRoom = createServerFn({ method: "POST" })
  .middleware([authMiddleware]).validator(askInput)
  .handler(async ({ context, data }) => (await import("./circle-desk.server")).askRoom(context.userId, data));
