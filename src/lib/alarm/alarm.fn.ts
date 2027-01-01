import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive } from "@/lib/social/access";
import type { Alarm } from "./alarm";

type Desk = { alarms: Alarm[]; phone: boolean };
export const myAlarms = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }): Promise<Desk> => {
  await assertActive(context.userId);
  return (await import("./alarm.server")).alarmsOf(context.userId);
});
export const changeAlarm = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: Partial<Alarm> & { action: "alarm-save" | "alarm-drop" | "alarm-quiet"; tz?: string }) => ({ ...input })).handler(async ({ context, data }): Promise<Desk> => {
  await assertActive(context.userId);
  return (await import("./alarm.server")).alarmAct(context.userId, data);
});
