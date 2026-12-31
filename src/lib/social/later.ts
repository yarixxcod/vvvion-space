import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

const record = (input: unknown) => (input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {});
const work = () => import("./later.server");

export const listLater = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: unknown) => String(input ?? ""))
  .handler(async ({ context, data }) => (await work()).laterList(context.userId, data));
export const putLater = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => { const raw = record(input); return { roomId: String(raw.roomId ?? ""), body: String(raw.body ?? ""), uploads: Array.isArray(raw.uploads) ? raw.uploads.map(String) : [], replyToId: raw.replyToId == null ? null : String(raw.replyToId), dueAt: String(raw.dueAt ?? "") }; })
  .handler(async ({ context, data }) => (await work()).laterPut(context.userId, data));
const change = (input: unknown) => { const raw = record(input); return { id: String(raw.id ?? ""), do: String(raw.do ?? ""), body: typeof raw.body === "string" ? raw.body : "", dueAt: typeof raw.dueAt === "string" ? raw.dueAt : "" }; };
export const changeLater = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(change)
  .handler(async ({ context, data }) => (await work()).laterChange(context.userId, data));
export const listLaterPosts = createServerFn({ method: "GET" }).middleware([authMiddleware])
  .handler(async ({ context }) => (await work()).laterPosts(context.userId));
export const changeLaterPost = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(change)
  .handler(async ({ context, data }) => (await work()).laterPostChange(context.userId, data));
