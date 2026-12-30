import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { FileJob } from "@/lib/files/archive.server";

export type StoragePlace = "disk" | "mega";
export type StorageItem = {
  id: string; folder: boolean; name: string; size: number; mime: string; at: string | null; count?: number; link?: string;
  /** Sent to the AI by the person; other files of the Disk were made by the AI. */ sent?: boolean;
  /** Only in a search over both places. */ place?: StoragePlace; parent?: string | null; parentName?: string | null;
};
export type StorageShelf = {
  place: StoragePlace; used: number; quota: number; price: number; step?: number; days?: number; until?: string | null; active: boolean; verified?: boolean; ready?: boolean;
  uploadMax: number; crumbs: { id: string; name: string }[]; share: string | null; items: StorageItem[];
};
export type StorageRoom = { id: string; name: string; depth: number };
export type { FileJob };

const words = (value: unknown, size: number) => (typeof value === "string" ? value.slice(0, size) : "");

/** The site and the app read the same shelves: one set of rules for both. */
export const readStorage = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { place?: unknown; folder?: unknown; q?: unknown; folders?: unknown };
    const query: Record<string, string> = { place: raw.place === "mega" || raw.place === "find" ? raw.place : "disk" };
    if (raw.folder) query.folder = words(raw.folder, 80);
    if (raw.q) query.q = words(raw.q, 80);
    if (raw.folders === true) query.folders = "1";
    return query;
  })
  .handler(async ({ context, data }): Promise<{ json: string }> => {
    await assertActive(context.userId);
    const { storageFor } = await import("@/lib/mobile/storage.server");
    return { json: JSON.stringify(await storageFor(context.userId, new URLSearchParams(data))) };
  });

export const changeStorage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as Record<string, unknown>;
    return {
      action: words(raw.action, 24), id: words(raw.id, 80), name: words(raw.name, 120), folder: words(raw.folder, 80) || null, once: words(raw.once, 80), isFolder: raw.isFolder === true,
      ids: Array.isArray(raw.ids) ? raw.ids.slice(0, 500).map((id) => words(id, 80)) : [],
    };
  })
  .handler(async ({ context, data }): Promise<{ json: string }> => {
    await assertActive(context.userId);
    const { storageAct } = await import("@/lib/mobile/storage.server");
    return { json: JSON.stringify(await storageAct(context.userId, data)) };
  });
