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

export function isSwipeReply(dx: number, dy: number, elapsed: number) {
  return elapsed < 500 && dx <= -56 && Math.abs(dy) < 28 && Math.abs(dx) >= Math.abs(dy) * 2;
}
