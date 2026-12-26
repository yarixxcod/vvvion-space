import type { Lang } from "../../lib/i18n.ts";

const LOCALES: Record<Lang, string> = { ru: "ru-RU", en: "en-GB", kk: "kk-KZ" };
const DAY_LABELS = {
  ru: { today: "Сегодня", yesterday: "Вчера" },
  en: { today: "Today", yesterday: "Yesterday" },
  kk: { today: "Бүгін", yesterday: "Кеше" },
};

export function threadDay(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toDateString();
}

export function threadDate(iso: string, lang: Lang, mode: "message" | "list" | "divider", now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = date.toDateString() === now.toDateString();
  if (mode === "message" || (mode === "list" && today)) {
    return date.toLocaleTimeString(LOCALES[lang], { hour: "2-digit", minute: "2-digit" });
  }
  if (mode === "divider") {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (today) return DAY_LABELS[lang].today;
    if (date.toDateString() === yesterday.toDateString()) return DAY_LABELS[lang].yesterday;
  }
  return date.toLocaleDateString(LOCALES[lang], {
    day: "numeric",
    month: "short",
    ...(mode === "divider" && date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** The server returns serializable message records. Retain object identity if their complete payload is unchanged. */
export function reuseThreadRows<T extends { id: string }>(current: T[] | null, incoming: T[]): T[] {
  if (!current?.length) return current && !incoming.length ? current : incoming;
  const byId = new Map(current.map(row => [row.id, row]));
  const next = incoming.map(row => {
    const old = byId.get(row.id);
    return old && (old === row || JSON.stringify(old) === JSON.stringify(row)) ? old : row;
  });
  return next.length === current.length && next.every((row, index) => row === current[index]) ? current : next;
}

/** How far a bubble has gone after the finger, up to 72 pixels. Null: the finger scrolls or goes the other way. */
export const REPLY_PULL = 56;
export function replyPull(dx: number, dy: number, pulling: boolean): number | null {
  if (!pulling && (dx > 8 || (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)))) return null;
  if (!pulling && (dx > -12 || Math.abs(dx) < Math.abs(dy) * 1.5)) return 0;
  return Math.min(0, Math.max(-72, dx));
}

type HistoryCursor = { id: string; createdAt: string };
type HistoryPage<T extends HistoryCursor> = { rows: T[]; hasMore: boolean };

// A search scans 1000 recent visible messages and history comes in pages of 120.
// Leave one extra request for messages that arrived after the search response.
export const HISTORY_SEARCH_MAX_PAGES = 9;

export async function loadHistoryMatch<T extends HistoryCursor>(
  cursor: HistoryCursor,
  id: string,
  load: (before: HistoryCursor) => Promise<HistoryPage<T>>,
  signal: AbortSignal,
) {
  const pages: T[][] = [];
  let hasMore = true;
  for (let i = 0; i < HISTORY_SEARCH_MAX_PAGES && hasMore; i++) {
    if (signal.aborted) break;
    const page = await load({ id: cursor.id, createdAt: cursor.createdAt });
    if (signal.aborted) break;
    hasMore = page.hasMore;
    if (!page.rows.length || !page.rows[0] || page.rows[0].id === cursor.id) break;
    pages.push(page.rows);
    if (page.rows.some(row => row.id === id)) return { rows: pages.reverse().flat(), found: true, hasMore };
    cursor = page.rows[0];
  }
  return { rows: pages.reverse().flat(), found: false, hasMore };
}

export function isVoiceCancelGesture(dx: number, dy: number) {
  return dx <= -52 || dy <= -52;
}
