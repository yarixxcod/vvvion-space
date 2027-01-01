import { useSyncExternalStore } from "react";
import type { Alarm } from "./alarm";
import { changeAlarm, myAlarms } from "./alarm.fn";

type Desk = { alarms: Alarm[] | null; phone: boolean; failed: boolean };
const EMPTY: Desk = { alarms: null, phone: false, failed: false };
let now: Desk = EMPTY;
const ears = new Set<() => void>();
const set = (next: Desk) => { now = next; for (const ear of ears) ear(); };
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const take = (row: { alarms: Alarm[]; phone: boolean }) => set({ ...row, failed: false });
export const alarmClient = {
  load: async () => { try { take(await myAlarms()); } catch { set({ ...now, failed: true }); } },
  save: async (row: Partial<Alarm>) => take(await changeAlarm({ data: { ...row, action: "alarm-save", tz: zone() } })),
  drop: async (id: string) => take(await changeAlarm({ data: { id, action: "alarm-drop" } })),
  /** It has rung, or a timer was stopped. */
  quiet: async (id: string) => take(await changeAlarm({ data: { id, action: "alarm-quiet" } })),
  forget: () => set(EMPTY),
};
export const useAlarms = (): Desk => useSyncExternalStore((ear) => { ears.add(ear); return () => { ears.delete(ear); }; }, () => now, () => EMPTY);

const HERE = "vvvion.alarm.here", EVENT = "vv-alarm-here";
/** Where nothing else would ring, the open tab does. */
export const ringsHere = (phone: boolean): boolean => { try { const own = localStorage.getItem(HERE); return own === null ? !phone : own === "1"; } catch { return !phone; } };
export const setRingsHere = (on: boolean) => { try { localStorage.setItem(HERE, on ? "1" : "0"); } catch { /* private mode */ } window.dispatchEvent(new Event(EVENT)); };
export const onRingsHere = (ear: () => void) => { window.addEventListener(EVENT, ear); return () => window.removeEventListener(EVENT, ear); };
