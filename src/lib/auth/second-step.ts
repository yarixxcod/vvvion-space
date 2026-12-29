import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import type { SecondView, SecondWay } from "./second-step.server";

/** The settings of the second step on the site. The app asks for the same through its own address. */
const text = (value: unknown, max: number) => typeof value === "string" ? value.slice(0, max) : "";
export const SECOND_ACTIONS = ["app-start", "app-confirm", "mail-start", "mail-confirm", "mail-send", "off", "spare", "forget"] as const;
export type SecondAnswer = { view: SecondView; secret?: string; address?: string; codes?: string[] | null };
export type SecondAsk = { action: (typeof SECOND_ACTIONS)[number]; password: string; code: string; way: SecondWay; what: "app" | "mail" | "all" };
export function secondInput(value: unknown): SecondAsk {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const action = SECOND_ACTIONS.find((item) => item === raw.action);
  if (!action) throw new Error("Действие не найдено");
  return { action, password: text(raw.password, 256), code: text(raw.code, 40), way: raw.way === "mail" || raw.way === "spare" ? raw.way : "app", what: raw.what === "app" || raw.what === "mail" ? raw.what : "all" };
}
export const secondAct = createServerOnlyFn(async (userId: string, ask: SecondAsk): Promise<SecondAnswer> => {
  const work = await import("./second-step.server");
  const done = async (more: Partial<SecondAnswer> = {}): Promise<SecondAnswer> => ({ view: await work.readSecond(userId), ...more });
  switch (ask.action) {
    case "app-start": { const { secret, address } = await work.startApp(userId, ask.password); return done({ secret, address }); }
    case "app-confirm": { const { codes } = await work.confirmApp(userId, ask.code); return done({ codes }); }
    case "mail-start": await work.startMail(userId, ask.password); return done();
    case "mail-confirm": { const { codes } = await work.confirmMail(userId, ask.code); return done({ codes }); }
    case "mail-send": await work.sendOwn(userId); return done();
    case "off": return { view: await work.turnOff(userId, ask) };
    case "spare": { const { codes } = await work.newSpare(userId, ask.password); return done({ codes }); }
    case "forget": await work.forgetDevices(userId); return done();
  }
});
export const readSecondStep = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<SecondView> => (await import("./second-step.server")).readSecond(context.userId));
export const runSecondStep = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator(secondInput).handler(({ context, data }): Promise<SecondAnswer> => secondAct(context.userId, data));
