import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import type { OnlineCheck, OnlineShelf } from "./online.server";
import type { OnlineFace, OnlineSong, OnlineState } from "./online-core";

export type { OnlineCheck, OnlineFace, OnlineShelf, OnlineSong, OnlineState };
const server = () => import("./online.server");
const word = (value: unknown) => (typeof value === "string" ? value.slice(0, 120) : "");

// ---------- for an administrator: the own account ----------
export const onlineAccount = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<OnlineState> => { await assertAdmin(context.userId); return (await server()).onlineState(context.userId); });
export const onlineBegin = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return (await server()).beginLogin(context.userId); });
export const onlinePoll = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return (await server()).pollLogin(context.userId); });
export const onlineCheck = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ steps: OnlineCheck[]; state: OnlineState }> => {
  await assertAdmin(context.userId);
  const { checkOnline, onlineState } = await server();
  const steps = await checkOnline(context.userId);
  return { steps, state: await onlineState(context.userId) };
});
export const onlineChange = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: { op: "show" | "hide" | "drop" }) => {
  if (!["show", "hide", "drop"].includes(input?.op)) throw new Error("Нечего изменить");
  return { op: input.op };
}).handler(async ({ context, data }): Promise<OnlineState> => {
  await assertAdmin(context.userId);
  const { dropOnline, showOnline, onlineState } = await server();
  if (data.op === "drop") await dropOnline(context.userId); else await showOnline(context.userId, data.op === "show");
  return onlineState(context.userId);
});

// ---------- in the music: for anyone else every answer is empty ----------
export const onlineHome = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<OnlineShelf> => { await assertActive(context.userId); return (await server()).onlineShelf(context.userId); });
export const onlineFind = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: string) => word(input)).handler(async ({ context, data }) => { await assertActive(context.userId); return (await server()).onlineSearch(context.userId, data); });
export const onlineSongsOf = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: string) => word(input)).handler(async ({ context, data }): Promise<OnlineSong[]> => { await assertActive(context.userId); return (await server()).onlinePick(context.userId, data); });
