import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "@/lib/social/access";
import type { YandexCheck, YandexShelf } from "./yandex.server";
import type { YandexFace, YandexSong, YandexState } from "./yandex-core";

export type { YandexCheck, YandexFace, YandexShelf, YandexSong, YandexState };
const server = () => import("./yandex.server");
const word = (value: unknown) => (typeof value === "string" ? value.slice(0, 120) : "");

// ---------- for an administrator: the own account ----------
export const yandexAccount = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<YandexState> => { await assertAdmin(context.userId); return (await server()).yandexState(context.userId); });
export const yandexBegin = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return (await server()).beginLogin(context.userId); });
export const yandexPoll = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return (await server()).pollLogin(context.userId); });
export const yandexCheck = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ steps: YandexCheck[]; state: YandexState }> => {
  await assertAdmin(context.userId);
  const { checkYandex, yandexState } = await server();
  const steps = await checkYandex(context.userId);
  return { steps, state: await yandexState(context.userId) };
});
export const yandexChange = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: { op: "show" | "hide" | "drop" }) => {
  if (!["show", "hide", "drop"].includes(input?.op)) throw new Error("Нечего изменить");
  return { op: input.op };
}).handler(async ({ context, data }): Promise<YandexState> => {
  await assertAdmin(context.userId);
  const { dropYandex, showYandex, yandexState } = await server();
  if (data.op === "drop") await dropYandex(context.userId); else await showYandex(context.userId, data.op === "show");
  return yandexState(context.userId);
});

// ---------- in the music: for anyone else every answer is empty ----------
export const yandexHome = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<YandexShelf> => { await assertActive(context.userId); return (await server()).yandexShelf(context.userId); });
export const yandexFind = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: string) => word(input)).handler(async ({ context, data }) => { await assertActive(context.userId); return (await server()).yandexSearch(context.userId, data); });
export const yandexSongsOf = createServerFn({ method: "GET" }).middleware([authMiddleware]).validator((input: string) => word(input)).handler(async ({ context, data }): Promise<YandexSong[]> => { await assertActive(context.userId); return (await server()).yandexPick(context.userId, data); });
