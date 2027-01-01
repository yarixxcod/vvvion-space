import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlarmClock, Check, Flag, Pause, Play, Plus, RotateCcw, Smartphone, Square, Timer, Trash2, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { HoldSheet } from "@/components/yaronetic/hold-sheet";
import { PageLoader } from "@/components/yaronetic/page-loader";
import { SectionUnavailable } from "@/components/yaronetic/section-unavailable";
import { clockOf, nextRing, SOUNDS, TIMER_MAX, type Alarm, type AlarmSound } from "@/lib/alarm/alarm";
import { alarmClient, ringsHere, setRingsHere, useAlarms } from "@/lib/alarm/client";
import { tryAlarmSound } from "@/lib/alarm/sound";
import { isApp } from "@/lib/app-bridge";
import { useLang, useTx } from "@/lib/lang";
import { uiLocale } from "@/lib/ui-format";
import "./alarm.css";

type Part = "alarm" | "timer" | "watch";
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const two = (n: number) => String(n).padStart(2, "0");
const fresh = (): Partial<Alarm> => ({ kind: "alarm", hour: 7, minute: 0, days: 0, label: "", sound: "dawn", buzz: true, rising: true, snooze: 10, on: true });
/** 7:05 or 1:02:09 */
export const counted = (ms: number) => { const all = Math.max(0, Math.ceil(ms / 1_000)), h = Math.floor(all / 3_600), m = Math.floor((all % 3_600) / 60), s = all % 60; return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`; };
function useNow(ms: number, live = true) { const [now, setNow] = useState(() => Date.now()); useEffect(() => { if (!live) return; setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), ms); return () => window.clearInterval(timer); }, [live, ms]); return now; }
const said = (error: unknown) => toast.error(error instanceof Error && error.message ? error.message : "Не получилось");

/** Alarm clocks, timers and a stopwatch. The phone rings by itself; here they are set and seen. */
export function AlarmDesk() {
  const tx = useTx();
  const desk = useAlarms();
  const [part, setPart] = useState<Part>("alarm");
  const [edit, setEdit] = useState<Partial<Alarm> | null>(null);
  const [here, setHere] = useState(false);
  useEffect(() => { void alarmClient.load(); }, []);
  useEffect(() => setHere(ringsHere(desk.phone)), [desk.phone]);
  const names = { alarm: tx({ ru: "Будильник", en: "Alarm", kk: "Оятқыш" }), timer: tx({ ru: "Таймер", en: "Timer", kk: "Таймер" }), watch: tx({ ru: "Секундомер", en: "Stopwatch", kk: "Секундомер" }) };
  if (!desk.alarms) return desk.failed ? <SectionUnavailable retry={() => void alarmClient.load()} /> : <PageLoader />;
  return <div className="h-full overflow-y-auto px-4 pt-3 pb-10"><div className="al">
    <div className="al-parts" role="group" aria-label={tx({ ru: "Что показать", en: "What to show", kk: "Не көрсету" })}>{(["alarm", "timer", "watch"] as const).map((id) => <button key={id} type="button" className="press" aria-pressed={part === id} onClick={() => setPart(id)}>{names[id]}</button>)}</div>
    {part === "alarm" ? <Alarms alarms={desk.alarms.filter((row) => row.kind === "alarm")} onEdit={setEdit} /> : part === "timer" ? <Timers alarms={desk.alarms.filter((row) => row.kind === "timer")} /> : <Watch />}
    {part !== "watch" && !isApp() ? <section className="al-where"><Smartphone aria-hidden /><p>{desk.phone
      ? tx({ ru: "Звонит приложение на телефоне, даже если оно закрыто.", en: "The app on your phone rings, even when it is closed.", kk: "Телефондағы қолданба жабық тұрса да шырылдайды." })
      : tx({ ru: "Чтобы будильник звонил при закрытом сайте, установите приложение 4.26 или новее.", en: "To ring with the site closed, install the app 4.26 or newer.", kk: "Сайт жабық кезде шырылдауы үшін 4.26 не одан жаңа қолданбаны орнатыңыз." })}</p>
      <label><input type="checkbox" checked={here} onChange={(event) => { setHere(event.target.checked); setRingsHere(event.target.checked); }} /><span>{tx({ ru: "Звонить и в этом браузере, пока вкладка открыта", en: "Ring in this browser too while the tab is open", kk: "Қойынды ашық тұрғанда осы браузерде де шырылдасын" })}</span></label></section> : null}
    {edit ? <Editor start={edit} onClose={() => setEdit(null)} /> : null}
  </div></div>;
}

function daysText(days: number, lang: string, tx: ReturnType<typeof useTx>) {
  if (days === 127) return tx({ ru: "Каждый день", en: "Every day", kk: "Күн сайын" });
  if (days === 31) return tx({ ru: "По будням", en: "Weekdays", kk: "Жұмыс күндері" });
  if (days === 96) return tx({ ru: "По выходным", en: "Weekends", kk: "Демалыс күндері" });
  return dayNames(lang).filter((_, at) => days & (1 << at)).join(", ");
}
const dayNames = (lang: string) => { const format = new Intl.DateTimeFormat(uiLocale(lang as "ru"), { weekday: "short", timeZone: "UTC" }); return Array.from({ length: 7 }, (_, at) => format.format(new Date(Date.UTC(2024, 0, 1 + at))).replace(".", "")); };

function Alarms({ alarms, onEdit }: { alarms: Alarm[]; onEdit: (alarm: Partial<Alarm>) => void }) {
  const tx = useTx(), lang = useLang(), now = useNow(20_000);
  const rings = useMemo(() => new Map(alarms.map((row) => [row.id, nextRing(row, new Date(now), zone())])), [alarms, now]);
  const first = [...rings.values()].filter((at): at is Date => at !== null).sort((a, b) => +a - +b)[0];
  const left = first ? Math.max(1, Math.round((+first - now) / 60_000)) : 0;
  const far = left >= 1_440 ? tx({ ru: `${Math.floor(left / 1_440)} д ${Math.floor((left % 1_440) / 60)} ч`, en: `${Math.floor(left / 1_440)} d ${Math.floor((left % 1_440) / 60)} h`, kk: `${Math.floor(left / 1_440)} күн ${Math.floor((left % 1_440) / 60)} сағ` }) : left >= 60 ? tx({ ru: `${Math.floor(left / 60)} ч ${left % 60} мин`, en: `${Math.floor(left / 60)} h ${left % 60} min`, kk: `${Math.floor(left / 60)} сағ ${left % 60} мин` }) : tx({ ru: `${left} мин`, en: `${left} min`, kk: `${left} мин` });
  const day = new Intl.DateTimeFormat(uiLocale(lang), { weekday: "short", day: "numeric", month: "short" });
  return <>
    <header className="al-next"><div><small>{first ? tx({ ru: "Ближайший звонок через", en: "The next one rings in", kk: "Келесі қоңырауға дейін" }) : tx({ ru: "Ни один не включён", en: "None is on", kk: "Қосулысы жоқ" })}</small><b>{first ? far : "--:--"}</b></div>
      <button type="button" className="press al-add" onClick={() => onEdit(fresh())}><Plus aria-hidden />{tx({ ru: "Добавить", en: "Add", kk: "Қосу" })}</button></header>
    {alarms.length ? <ul className="al-list">{alarms.map((row) => { const at = rings.get(row.id) ?? null, on = at !== null; return <li key={row.id} data-on={on || undefined}>
      <button type="button" className="press al-time" onClick={() => onEdit(row)} aria-label={`${tx({ ru: "Изменить будильник", en: "Change the alarm", kk: "Оятқышты өзгерту" })} ${clockOf(row)}`}><b>{clockOf(row)}</b><span>{[row.label, row.days ? daysText(row.days, lang, tx) : at ? day.format(at) : tx({ ru: "Один раз", en: "Once", kk: "Бір рет" })].filter(Boolean).join(", ")}</span></button>
      <button type="button" role="switch" aria-checked={on} className="al-switch" aria-label={`${clockOf(row)} ${row.label}`.trim()} onClick={() => void alarmClient.save({ ...row, on: !on }).catch(said)}><i /></button></li>; })}</ul>
      : <div className="al-empty"><AlarmClock aria-hidden /><p>{tx({ ru: "Добавьте будильник или попросите ИИ: «Разбуди меня завтра в 7:30».", en: "Add an alarm or ask the AI: “Wake me at 7:30 tomorrow”.", kk: "Оятқыш қосыңыз немесе ЖИ-ден сұраңыз: «Ертең 7:30-да оят»." })}</p></div>}
  </>;
}

export const soundName = (id: AlarmSound, tx: ReturnType<typeof useTx>) => ({ dawn: tx({ ru: "Рассвет", en: "Dawn", kk: "Таң" }), bell: tx({ ru: "Звонок", en: "Bell", kk: "Қоңырау" }), pulse: tx({ ru: "Сигнал", en: "Signal", kk: "Белгі" }), birds: tx({ ru: "Птицы", en: "Birds", kk: "Құстар" }) })[id];

function Editor({ start, onClose }: { start: Partial<Alarm>; onClose: () => void }) {
  const tx = useTx(), lang = useLang();
  const [row, setRow] = useState(start), [busy, setBusy] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const put = (part: Partial<Alarm>) => setRow((now) => ({ ...now, ...part }));
  const title = row.id ? tx({ ru: "Будильник", en: "Alarm", kk: "Оятқыш" }) : tx({ ru: "Новый будильник", en: "New alarm", kk: "Жаңа оятқыш" });
  async function save(event: FormEvent) { event.preventDefault(); setBusy(true); try { await alarmClient.save({ ...row, on: true }); onClose(); } catch (error) { said(error); setBusy(false); } }
  return <HoldSheet title={title} onClose={onClose}><form className="al-form" onSubmit={(event) => void save(event)}>
    <div className="al-wheels" role="group" aria-label={tx({ ru: "Время", en: "Time", kk: "Уақыты" })}>
      <Wheel value={row.hour ?? 7} top={23} label={tx({ ru: "часы", en: "hours", kk: "сағат" })} onChange={(hour) => put({ hour, day: null })} /><i>:</i>
      <Wheel value={row.minute ?? 0} top={59} label={tx({ ru: "минуты", en: "minutes", kk: "минут" })} onChange={(minute) => put({ minute, day: null })} /></div>
    <div className="al-days" role="group" aria-label={tx({ ru: "Повторять", en: "Repeat", kk: "Қайталау" })}>{dayNames(lang).map((name, at) => <button key={name} type="button" className="press" aria-pressed={Boolean((row.days ?? 0) & (1 << at))} onClick={() => put({ days: (row.days ?? 0) ^ (1 << at), day: null })}>{name}</button>)}</div>
    <label className="al-field"><span>{tx({ ru: "Название", en: "Name", kk: "Атауы" })}</span><input value={row.label ?? ""} maxLength={80} onChange={(event) => put({ label: event.target.value })} /></label>
    <div><span className="al-cap">{tx({ ru: "Звук", en: "Sound", kk: "Дыбыс" })}</span><div className="al-chips">{SOUNDS.map((id) => <button key={id} type="button" className="press" aria-pressed={row.sound === id} onClick={() => { put({ sound: id }); stop.current?.(); stop.current = tryAlarmSound(id, 4_500); }}><Volume2 aria-hidden />{soundName(id, tx)}</button>)}</div></div>
    <div><span className="al-cap">{tx({ ru: "Отложить на", en: "Snooze for", kk: "Кейінге қалдыру" })}</span><div className="al-chips">{[5, 10, 15, 20].map((n) => <button key={n} type="button" className="press" aria-pressed={row.snooze === n} onClick={() => put({ snooze: n })}>{n} {tx({ ru: "мин", en: "min", kk: "мин" })}</button>)}</div></div>
    <label className="al-tick"><input type="checkbox" checked={row.rising !== false} onChange={(event) => put({ rising: event.target.checked })} />{tx({ ru: "Громкость растёт плавно", en: "The volume grows slowly", kk: "Дыбыс біртіндеп күшейеді" })}</label>
    <label className="al-tick"><input type="checkbox" checked={row.buzz !== false} onChange={(event) => put({ buzz: event.target.checked })} />{tx({ ru: "Вибрация", en: "Vibration", kk: "Діріл" })}</label>
    <div className="al-foot">{row.id ? <button type="button" className="press al-drop" disabled={busy} onClick={() => { setBusy(true); alarmClient.drop(row.id!).then(onClose, (error) => { said(error); setBusy(false); }); }}><Trash2 aria-hidden />{tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</button> : null}
      <button type="submit" className="press al-main" disabled={busy}><Check aria-hidden />{tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}</button></div>
  </form></HoldSheet>;
}

/** Two digits: typed, or turned with the arrows and the wheel of a mouse. */
function Wheel({ value, top, label, onChange }: { value: number; top: number; label: string; onChange: (n: number) => void }) {
  const turn = (by: number) => onChange((value + by + top + 1) % (top + 1));
  return <label><input inputMode="numeric" role="spinbutton" aria-valuenow={value} aria-valuemin={0} aria-valuemax={top} value={two(value)} aria-label={label} onFocus={(event) => event.target.select()} onKeyDown={(event) => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); turn(event.key === "ArrowUp" ? 1 : -1); } }} onWheel={(event) => { if (document.activeElement === event.currentTarget) turn(event.deltaY < 0 ? 1 : -1); }}
    onChange={(event) => { const n = Number(event.target.value.replace(/\D/g, "").slice(-2)) || 0; onChange(n > top ? n % 10 : n); }} /><span>{label}</span></label>;
}

function Timers({ alarms }: { alarms: Alarm[] }) {
  const tx = useTx();
  const [length, setLength] = useState({ h: 0, m: 5, s: 0 }), [busy, setBusy] = useState(false);
  const seconds = length.h * 3_600 + length.m * 60 + length.s;
  const live = alarms.some((row) => row.on && row.endsAt);
  const now = useNow(250, live);
  async function begin(all: number, old?: Alarm) { if (all < 1 || all > TIMER_MAX) return; setBusy(true); try { await alarmClient.save({ kind: "timer", seconds: all, label: "", sound: "bell", rising: false, ...(old ?? {}), on: true }); } catch (error) { said(error); } setBusy(false); }
  const wheel = (id: "h" | "m" | "s", top: number, label: string) => <Wheel value={length[id]} top={top} label={label} onChange={(n) => setLength((was) => ({ ...was, [id]: n }))} />;
  return <>
    {alarms.length ? <ul className="al-timers">{alarms.map((row) => { const left = row.on && row.endsAt ? Date.parse(row.endsAt) - now : 0, runs = left > 0, ratio = runs ? left / (row.seconds * 1_000) : 0; return <li key={row.id} data-on={runs || undefined}>
      <svg viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="54" /><circle cx="60" cy="60" r="54" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - Math.min(1, ratio)} /></svg>
      <div><b role="timer">{counted(runs ? left : row.seconds * 1_000)}</b><small>{row.label || counted(row.seconds * 1_000)}</small></div>
      <span>{runs ? <button type="button" className="press al-round" aria-label={tx({ ru: "Остановить таймер", en: "Stop the timer", kk: "Таймерді тоқтату" })} onClick={() => void alarmClient.quiet(row.id).catch(said)}><Square aria-hidden /></button> : <button type="button" className="press al-round" aria-label={tx({ ru: "Запустить снова", en: "Start again", kk: "Қайта қосу" })} onClick={() => void begin(row.seconds, row)}><Play aria-hidden /></button>}
        <button type="button" className="press al-round" aria-label={tx({ ru: "Удалить таймер", en: "Delete the timer", kk: "Таймерді жою" })} onClick={() => void alarmClient.drop(row.id).catch(said)}><Trash2 aria-hidden /></button></span></li>; })}</ul> : null}
    <form className="al-set" onSubmit={(event) => { event.preventDefault(); void begin(seconds); }}>
      <div className="al-wheels">{wheel("h", 23, tx({ ru: "часы", en: "hours", kk: "сағат" }))}<i>:</i>{wheel("m", 59, tx({ ru: "минуты", en: "minutes", kk: "минут" }))}<i>:</i>{wheel("s", 59, tx({ ru: "секунды", en: "seconds", kk: "секунд" }))}</div>
      <div className="al-chips">{[1, 3, 5, 10, 15, 30, 60].map((n) => <button key={n} type="button" className="press" onClick={() => setLength({ h: Math.floor(n / 60), m: n % 60, s: 0 })}>{n} {tx({ ru: "мин", en: "min", kk: "мин" })}</button>)}</div>
      <button type="submit" className="press al-main" disabled={busy || !seconds}><Timer aria-hidden />{tx({ ru: "Запустить", en: "Start", kk: "Бастау" })}</button>
    </form>
  </>;
}

const WATCH = "vvvion.stopwatch";
type Run = { from: number | null; kept: number; laps: number[] };
const ZERO: Run = { from: null, kept: 0, laps: [] };
function Watch() {
  const tx = useTx();
  const [run, setRun] = useState<Run>(ZERO);
  useEffect(() => { try { const was = JSON.parse(localStorage.getItem(WATCH) ?? "null") as Run | null; if (was && Array.isArray(was.laps)) setRun(was); } catch { /* private mode */ } }, []);
  const keep = (next: Run) => { setRun(next); try { localStorage.setItem(WATCH, JSON.stringify(next)); } catch { /* private mode */ } };
  const now = useNow(47, run.from !== null), past = run.kept + (run.from === null ? 0 : Math.max(0, now - run.from));
  const text = (ms: number) => { const cs = Math.floor(ms / 10) % 100, s = Math.floor(ms / 1_000) % 60, m = Math.floor(ms / 60_000) % 60, h = Math.floor(ms / 3_600_000); return `${h ? `${h}:` : ""}${two(m)}:${two(s)},${two(cs)}`; };
  return <div className="al-watch"><b role="timer">{text(past)}</b>
    <div><button type="button" className="press al-round" disabled={!past} aria-label={run.from === null ? tx({ ru: "Сбросить", en: "Reset", kk: "Нөлдеу" }) : tx({ ru: "Круг", en: "Lap", kk: "Айналым" })} onClick={() => keep(run.from === null ? ZERO : { ...run, laps: [past, ...run.laps].slice(0, 99) })}>{run.from === null ? <RotateCcw aria-hidden /> : <Flag aria-hidden />}</button>
      <button type="button" className="press al-go" aria-label={run.from === null ? tx({ ru: "Старт", en: "Start", kk: "Бастау" }) : tx({ ru: "Пауза", en: "Pause", kk: "Кідірту" })} onClick={() => keep(run.from === null ? { ...run, from: Date.now() } : { ...run, from: null, kept: past })}>{run.from === null ? <Play aria-hidden /> : <Pause aria-hidden />}</button></div>
    {run.laps.length ? <ol>{run.laps.map((at, index) => <li key={run.laps.length - index}><span>{run.laps.length - index}</span><b>{text(at - (run.laps[index + 1] ?? 0))}</b><small>{text(at)}</small></li>)}</ol> : null}</div>;
}
