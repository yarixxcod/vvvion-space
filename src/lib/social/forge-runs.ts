import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import { DISK_ID } from "@/lib/social/disk-path";
import type { ForgeRunStatus, ForgeRunView, ForgeWay } from "./forge-runs.server";

export type { ForgeRunStatus, ForgeRunView, ForgeWay };
const row = (input: unknown) => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});
const project = (input: unknown) => { if (typeof input !== "string" || !DISK_ID.test(input)) throw new Error("Проект не найден"); return input; };

/** Work on a project goes on by itself on the server; the page only looks at it. */
export const startForge = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = row(input);
    const task = typeof raw.task === "string" ? raw.task.trim().slice(0, 2_000) : "";
    const model = typeof raw.model === "string" && /^[\w.:/@+-]{1,200}$/.test(raw.model) ? raw.model : "";
    if (!task || !model) throw new Error("Опишите задание и выберите модель");
    const way: ForgeWay = raw.way === "review" || raw.way === "auto" ? raw.way : "now";
    const lang = raw.lang === "en" || raw.lang === "kk" ? raw.lang : "ru";
    return { project: project(raw.project), task, model, way, lang, active: typeof raw.active === "string" ? raw.active.slice(0, 100) : "" } as const;
  })
  .handler(async ({ context, data }): Promise<ForgeRunView> => {
    await assertActive(context.userId);
    const { isPremium } = await import("@/lib/social/premium");
    if (!await isPremium(context.userId)) throw new Error("Для Forge нужен VVVion Premium.");
    return (await import("./forge-runs.server")).startForgeRun(context.userId, data);
  });

export const readForge = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: unknown) => project(row(input).project))
  .handler(async ({ context, data }): Promise<ForgeRunView | null> => (await import("./forge-runs.server")).readForgeRun(context.userId, data));

/** What is being built now, for the list of projects. */
export const busyForge = createServerFn({ method: "GET" }).middleware([authMiddleware])
  .handler(async ({ context }) => (await import("./forge-runs.server")).openForgeRuns(context.userId));

export const stopForge = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: unknown) => project(row(input).project))
  .handler(async ({ context, data }) => { await (await import("./forge-runs.server")).stopForgeRuns(context.userId, data); return { ok: true }; });

export const closeProposal = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: unknown) => String(row(input).id ?? "").slice(0, 40))
  .handler(async ({ context, data }) => { await (await import("./forge-runs.server")).closeForgeProposal(context.userId, data); return { ok: true }; });
