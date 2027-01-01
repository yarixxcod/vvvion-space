import { useEffect, useRef, useState } from "react";
import { AlarmClock, Moon } from "lucide-react";
import { clockOf, nextRing, type Alarm } from "@/lib/alarm/alarm";
import { alarmClient, onRingsHere, ringsHere, useAlarms } from "@/lib/alarm/client";
import { playAlarmSound } from "@/lib/alarm/sound";
import { isApp } from "@/lib/app-bridge";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useTx } from "@/lib/lang";
import "./alarm.css";

/** The open tab rings where no phone would. In the app the app itself does it. */
export function AlarmHost() {
  const tx = useTx();
  const user = useCurrentUserState().user?.id ?? "";
  const desk = useAlarms();
  const [rev, setRev] = useState(0), [ring, setRing] = useState<Alarm | null>(null), [later, setLater] = useState<{ alarm: Alarm; at: number } | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const off = typeof window === "undefined" || isApp();
  useEffect(() => { if (off || !user) { alarmClient.forget(); return; } const timer = window.setTimeout(() => void alarmClient.load(), 4_000); const seen = () => { if (!document.hidden) void alarmClient.load(); }; document.addEventListener("visibilitychange", seen); return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", seen); }; }, [off, user]);
  useEffect(() => onRingsHere(() => setRev((n) => n + 1)), []);
  useEffect(() => {
    if (off || !desk.alarms || ring || !ringsHere(desk.phone)) return;
    const now = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const all = desk.alarms.flatMap((alarm) => { const at = nextRing(alarm, now, zone); return at ? [{ alarm, at: +at }] : []; });
    if (later) all.push(later);
    const next = all.sort((a, b) => a.at - b.at)[0];
    if (!next) return;
    // A longer wait than a day is looked at again: a timer of a browser cannot be longer than 24 days, and clocks are changed.
    const wait = Math.max(0, next.at - Date.now()), timer = window.setTimeout(() => { if (wait > 86_400_000) setRev((n) => n + 1); else { setLater(null); setRing(next.alarm); } }, Math.min(wait, 86_400_000));
    return () => window.clearTimeout(timer);
  }, [desk, later, off, rev, ring]);
  useEffect(() => {
    if (!ring) return;
    const stop = playAlarmSound(ring.sound, ring.rising), was = document.title;
    if (ring.buzz) navigator.vibrate?.([600, 400, 600, 400, 600, 400, 600]);
    document.title = `⏰ ${ring.label || (ring.kind === "timer" ? "Таймер" : clockOf(ring))}`;
    first.current?.focus();
    const quiet = window.setTimeout(() => setRing(null), 10 * 60_000);
    return () => { stop(); navigator.vibrate?.(0); document.title = was; window.clearTimeout(quiet); };
  }, [ring]);
  if (!ring) return null;
  const over = () => { setRing(null); if (ring.kind === "timer" || !ring.days) void alarmClient.quiet(ring.id).catch(() => undefined); };
  return <div className="al-ring" role="alertdialog" aria-modal="true" aria-label={ring.label || tx({ ru: "Будильник", en: "Alarm", kk: "Оятқыш" })}>
    <span><AlarmClock aria-hidden /></span><b>{ring.kind === "timer" ? tx({ ru: "Время вышло", en: "Time is up", kk: "Уақыт бітті" }) : clockOf(ring)}</b>{ring.label ? <p>{ring.label}</p> : null}
    <button ref={first} type="button" className="press al-main" onClick={over}>{tx({ ru: "Выключить", en: "Turn off", kk: "Өшіру" })}</button>
    {ring.kind === "alarm" ? <button type="button" className="press al-later" onClick={() => { setLater({ alarm: ring, at: Date.now() + ring.snooze * 60_000 }); setRing(null); }}><Moon aria-hidden />{tx({ ru: `Ещё ${ring.snooze} минут`, en: `${ring.snooze} more minutes`, kk: `Тағы ${ring.snooze} минут` })}</button> : null}
  </div>;
}
