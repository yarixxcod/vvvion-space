import { useCallback, useEffect, useRef, useState, type PointerEvent as Touch, type MouseEvent as Press, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Clock3, X } from "lucide-react";
import { toast } from "sonner";
import { pushBackLayer } from "@/lib/app-back";
import { haptic } from "@/lib/haptic";
import type { Lang } from "@/lib/i18n";
import { useLang, useTx } from "@/lib/lang";
import { localizeKnownUiError } from "@/lib/public-ui-error";
import { dueMoment, laterHints, LATER_DAYS } from "@/lib/social/later-core";
import "./later.css";

const LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-GB", kk: "kk-KZ" };
/** "сегодня, 20:00" or "5 января, 09:00": in the time of the device. */
export function laterWhen(at: Date, lang: Lang): string {
  const time = at.toLocaleTimeString(LOCALE[lang], { hour: "2-digit", minute: "2-digit" });
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = Math.floor((at.getTime() - start.getTime()) / 86_400_000);
  const near = days === 0 ? { ru: "сегодня", en: "today", kk: "бүгін" } : days === 1 ? { ru: "завтра", en: "tomorrow", kk: "ертең" } : null;
  const day = near ? near[lang] : at.toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", ...(at.getFullYear() !== start.getFullYear() ? { year: "numeric" } : {}) });
  return `${day}, ${time}`;
}
const two = (value: number) => String(value).padStart(2, "0");
const dayOf = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
const timeOf = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const tx = useTx();
  const close = useRef(onClose); close.current = onClose;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    const back = pushBackLayer(() => close.current());
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close.current(); } };
    window.addEventListener("keydown", onKey, true);
    return () => { back(); window.removeEventListener("keydown", onKey, true); if (before instanceof HTMLElement) before.focus({ preventScroll: true }); };
  }, []);
  // The editor of a post is a dialog of its own: touches here must not reach it.
  const stay = (event: { stopPropagation(): void }) => event.stopPropagation();
  return createPortal(
    <div className="vv-sheet-scrim pointer-events-auto fixed inset-0 z-[240] flex items-end justify-center sm:items-center" onPointerDown={stay} onFocus={stay} onClick={(event) => { event.stopPropagation(); onClose(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="vv-sheet max-h-[88dvh] w-full max-w-md overflow-y-auto p-4 outline-none" onClick={stay}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="press -mr-2 grid size-11 place-items-center rounded-full text-muted" onClick={onClose} aria-label={tx({ ru: "Закрыть", en: "Close", kk: "Жабу" })}><X className="size-5" aria-hidden /></button>
        </div>
        {children}
      </div>
    </div>, document.body);
}

/** A ready moment or a day and an hour of one's own. */
export function TimeSheet({ title, verb, from, onPick, onClose }: { title: string; /** The word before the time on the button. */ verb: string; from?: string; onPick: (at: string) => Promise<unknown> | void; onClose: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const [hints] = useState(() => laterHints());
  const [at, setAt] = useState(() => { if (from) return new Date(from); const next = new Date(Date.now() + 3_600_000); next.setSeconds(0, 0); return next; });
  const [busy, setBusy] = useState(false);
  const names = { hour: tx({ ru: "Через час", en: "In an hour", kk: "Бір сағаттан кейін" }), evening: tx({ ru: "Вечером", en: "This evening", kk: "Кешке" }), tomorrow: tx({ ru: "Завтра утром", en: "Tomorrow morning", kk: "Ертең таңертең" }), monday: tx({ ru: "В понедельник", en: "On Monday", kk: "Дүйсенбіде" }) };
  const change = (day: string, time: string) => { const next = new Date(`${day}T${time}`); if (Number.isFinite(next.getTime())) setAt(next); };
  const now = new Date();
  async function go() {
    const due = dueMoment(at.toISOString());
    if ("error" in due) { toast.error(localizeKnownUiError(new Error(due.error), lang) ?? due.error); return; }
    setBusy(true);
    try { await onPick(due.at); haptic("medium"); onClose(); } catch { setBusy(false); }
  }
  return <Frame title={title} onClose={onClose}>
    <div className="lt-hints">{hints.map((hint) => <button key={hint.key} type="button" className="press" aria-pressed={hint.at.getTime() === at.getTime()} onClick={() => { haptic("selection"); setAt(hint.at); }}>
      <span>{names[hint.key]}</span><time dateTime={hint.at.toISOString()}>{laterWhen(hint.at, lang)}</time></button>)}</div>
    <div className="lt-own">
      <label>{tx({ ru: "День", en: "Day", kk: "Күні" })}<input className="field" type="date" value={dayOf(at)} min={dayOf(now)} max={dayOf(new Date(now.getTime() + LATER_DAYS * 86_400_000))} onChange={(event) => change(event.target.value, timeOf(at))} /></label>
      <label>{tx({ ru: "Время", en: "Time", kk: "Уақыты" })}<input className="field" type="time" value={timeOf(at)} onChange={(event) => change(dayOf(at), event.target.value)} /></label>
    </div>
    <button type="button" className="press lt-go" disabled={busy} onClick={() => void go()}>{verb} {laterWhen(at, lang)}</button>
  </Frame>;
}

export type LaterRow = { id: string; text: string; /** Names of the files, shown when there are no words. */ note?: string; /** A sticker or a card: its words are not changed. */ fixed?: boolean; dueAt: string; problem?: string | null };
/** What waits for its time: send now, move, change, delete. */
export function LaterList({ title, rows, now, onAct, onText, onClose }: { title: string; rows: LaterRow[]; now: string; onAct: (id: string, act: "now" | "delete" | "time", at?: string) => Promise<unknown>; onText?: (id: string, text: string) => Promise<unknown>; onClose: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const [words, setWords] = useState<{ id: string; text: string } | null>(null);
  const [moving, setMoving] = useState<LaterRow | null>(null);
  const [busy, setBusy] = useState("");
  const act = async (id: string, what: "now" | "delete" | "time", at?: string) => {
    setBusy(id);
    try { await onAct(id, what, at); }
    catch (error) { toast.error(localizeKnownUiError(error, lang) ?? (error instanceof Error ? error.message : "")); throw error; }
    finally { setBusy(""); }
  };
  return <Frame title={title} onClose={onClose}>
    {rows.length ? <ul className="lt-list">{rows.map((row) => <li key={row.id}>
      <time dateTime={row.dueAt}>{laterWhen(new Date(row.dueAt), lang)}</time>
      {words?.id === row.id ? <textarea className="field mt-2 min-h-24" autoFocus maxLength={4000} value={words.text} onChange={(event) => setWords({ id: row.id, text: event.target.value })} /> : <p>{row.text || row.note}</p>}
      {row.problem ? <p className="lt-bad" role="status">{localizeKnownUiError(new Error(row.problem), lang) ?? row.problem}</p> : null}
      {words?.id === row.id ? <div>
        <button type="button" disabled={busy === row.id} onClick={() => { setBusy(row.id); void onText!(row.id, words.text).then(() => setWords(null), (error: unknown) => toast.error(localizeKnownUiError(error, lang) ?? (error instanceof Error ? error.message : ""))).finally(() => setBusy("")); }}>{tx({ ru: "Сохранить", en: "Save", kk: "Сақтау" })}</button>
        <button type="button" onClick={() => setWords(null)}>{tx({ ru: "Отмена", en: "Cancel", kk: "Бас тарту" })}</button>
      </div> : <div>
        <button type="button" disabled={busy === row.id} onClick={() => void act(row.id, "now").catch(() => undefined)}>{now}</button>
        <button type="button" disabled={busy === row.id} onClick={() => setMoving(row)}>{tx({ ru: "Другое время", en: "Change the time", kk: "Басқа уақыт" })}</button>
        {onText && !row.fixed ? <button type="button" disabled={busy === row.id} onClick={() => setWords({ id: row.id, text: row.text })}>{tx({ ru: "Изменить", en: "Edit", kk: "Өзгерту" })}</button> : null}
        <button type="button" data-danger disabled={busy === row.id} onClick={() => void act(row.id, "delete").catch(() => undefined)}>{tx({ ru: "Удалить", en: "Delete", kk: "Жою" })}</button>
      </div>}
    </li>)}</ul> : <p className="py-8 text-center text-sm text-muted">{tx({ ru: "Здесь пусто: всё уже отправлено", en: "Nothing here: everything has been sent", kk: "Мұнда бос: бәрі жіберілді" })}</p>}
    {moving ? <TimeSheet title={tx({ ru: "Другое время", en: "Change the time", kk: "Басқа уақыт" })} verb={tx({ ru: "Перенести на", en: "Move to", kk: "Ауыстыру:" })} from={moving.dueAt} onPick={(at) => act(moving.id, "time", at)} onClose={() => setMoving(null)} /> : null}
  </Frame>;
}

export function LaterBar({ rows, onOpen }: { rows: LaterRow[]; onOpen: () => void }) {
  const tx = useTx();
  const lang = useLang();
  const first = rows[0];
  if (!first) return null;
  const bad = rows.some((row) => row.problem);
  return <button type="button" className="press lt-bar" data-bad={bad || undefined} onClick={onOpen}><Clock3 aria-hidden />
    <span className="min-w-0 flex-1 truncate">{bad ? tx({ ru: "Отложенное не ушло. Посмотреть", en: "A scheduled one was not sent. View", kk: "Кейінге қалдырылған жіберілмеді. Қарау" }) : `${tx({ ru: "Отложено", en: "Scheduled", kk: "Кейінге қалдырылды" })}: ${rows.length}`}</span>
    {bad ? null : <time className="text-xs text-muted">{laterWhen(new Date(first.dueAt), lang)}</time>}
  </button>;
}

/** A hold or a right click on the send button asks for a time; a tap stays a tap. */
export function useHoldForLater(open: () => void) {
  const timer = useRef(0);
  const fired = useRef(false);
  const stop = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => stop, [stop]);
  return {
    onPointerDown: (event: Touch) => { fired.current = false; if (event.button !== 0) return; stop(); timer.current = window.setTimeout(() => { fired.current = true; haptic("medium"); open(); }, 480); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onContextMenu: (event: Press) => { event.preventDefault(); stop(); if (!fired.current) { fired.current = true; open(); } },
    onClickCapture: (event: Press) => { if (fired.current) { fired.current = false; event.preventDefault(); event.stopPropagation(); } },
  };
}
