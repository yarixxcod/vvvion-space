import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import { megaUrl, type MegaUrlJob } from "./mega-url-core";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const row = (input: unknown) => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});

/** null: this person is not an administrator, the form is not shown. */
export const megaUrlJobs = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<MegaUrlJob[] | null> => {
  if ((await assertActive(context.userId)).role !== "admin") return null;
  return (await import("./mega-url.server")).listUrlJobs(context.userId);
});

export const startMegaUrl = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const folder = row(input).folder;
    if (folder !== null && (typeof folder !== "string" || !UUID.test(folder))) throw new Error("Папка не найдена");
    return { url: megaUrl(row(input).url), folder };
  })
  .handler(async ({ context, data }): Promise<MegaUrlJob[]> => {
    await assertAdmin(context.userId);
    const jobs = await import("./mega-url.server");
    await jobs.startUrlJob(context.userId, data.url, data.folder);
    return jobs.listUrlJobs(context.userId);
  });

export const stopMegaUrl = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const id = row(input).id;
    if (typeof id !== "string" || !UUID.test(id)) throw new Error("Загрузка не найдена");
    return id;
  })
  .handler(async ({ context, data }): Promise<MegaUrlJob[]> => {
    await assertAdmin(context.userId);
    const jobs = await import("./mega-url.server");
    jobs.stopUrlJob(context.userId, data);
    return jobs.listUrlJobs(context.userId);
  });
