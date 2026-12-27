export type PushKind = "messages" | "ai" | "subs" | "money" | "security" | "system" | "calendar";
export type PushSettings = {
  messages: boolean;
  ai: boolean;
  subs: boolean;
  money: boolean;
  security: boolean;
  system: boolean;
  calendar: boolean;
  preview: boolean;
  quietFrom: number;
  quietTo: number;
  /** Whose hours these are. */
  timeZone?: string;
};
export type SubWindow = "3d" | "1d" | "expired";
export type SubProduct = "mega" | "premium" | "vpn";

export const PUSH_DEFAULTS: PushSettings = {
  messages: true,
  ai: true,
  subs: true,
  money: true,
  security: true,
  system: false,
  calendar: true,
  preview: false,
  quietFrom: 0,
  quietTo: 0,
  timeZone: "Europe/Moscow",
};
export function validTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 64 || !/^[A-Za-z0-9_+/-]+$/.test(value)) return false;
  try { new Intl.DateTimeFormat("en-GB", { timeZone: value }); return true; } catch { return false; }
}

const DAY = 86_400_000;

export function validPushToken(token: unknown): token is string {
  if (typeof token !== "string") return false;
  if (token.length < 100 || token.length > 4096) return false;
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  if (/[\s\u0000-\u001f]/.test(token)) return false;
  return true;
}

/** Site path only. Rejects absolute URLs, protocol-relative paths and whitespace. */
export function validPushPath(url: unknown): url is string {
  if (typeof url !== "string") return false;
  if (url.length < 1 || url.length > 300) return false;
  if (!url.startsWith("/") || url.startsWith("//")) return false;
  if (/[\s\\]/.test(url) || url.includes("://") || url.includes("..")) return false;
  return true;
}

export function clipText(value: string, max: number) {
  // eslint-disable-next-line no-control-regex -- Strip forbidden control bytes from untrusted input.
  return value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function flag(value: unknown, fallback: boolean) {
  if (value === true || value === 1 || value === "t" || value === "true") return true;
  if (value === false || value === 0 || value === "f" || value === "false") return false;
  return fallback;
}

function hour(value: unknown, fallback: number) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 23) return fallback;
  return n;
}

export function settingsFrom(row: Partial<PushSettings> | null | undefined): PushSettings {
  return {
    messages: flag(row?.messages, true),
    ai: flag(row?.ai, true),
    subs: flag(row?.subs, true),
    money: flag(row?.money, true),
    security: true,
    system: flag(row?.system, false),
    calendar: flag(row?.calendar, true),
    preview: flag(row?.preview, false),
    quietFrom: hour(row?.quietFrom, 0),
    quietTo: hour(row?.quietTo, 0),
    timeZone: validTimeZone(row?.timeZone) ? row.timeZone : "Europe/Moscow",
  };
}

/** A device updates only the fields an account owner changed. Security cannot be disabled. */
export function mergePushSettings(current: PushSettings, change: Record<string, unknown>): PushSettings {
  const bool = (key: keyof PushSettings, fallback: boolean) => {
    const value = change[key];
    return typeof value === "boolean" ? value : fallback;
  };
  const time = (key: "quietFrom" | "quietTo") => {
    const value = change[key];
    return typeof value === "number" ? hour(value, current[key]) : current[key];
  };
  return {
    messages: bool("messages", current.messages),
    ai: bool("ai", current.ai),
    subs: bool("subs", current.subs),
    money: bool("money", current.money),
    security: true,
    system: bool("system", current.system),
    calendar: bool("calendar", current.calendar),
    preview: bool("preview", current.preview),
    quietFrom: time("quietFrom"),
    quietTo: time("quietTo"),
    timeZone: validTimeZone(change.timeZone) ? change.timeZone : current.timeZone,
  };
}

/** Quiet hours wrap past midnight. Security is never quiet. Hours go by the clock of the person. */
export function inQuietHours(settings: Pick<PushSettings, "quietFrom" | "quietTo" | "timeZone">, now = new Date()): boolean {
  const from = settings.quietFrom;
  const to = settings.quietTo;
  if (from === to) return false;
  const clock = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: validTimeZone(settings.timeZone) ? settings.timeZone : "Europe/Moscow" }).format(now));
  if (!Number.isFinite(clock)) return false;
  if (from < to) return clock >= from && clock < to;
  return clock >= from || clock < to;
}

export function appAtLeast(version: string | null, least: string): boolean {
  const parts = (value: string) => (/^\D*(\d+)\.(\d+)(?:\.(\d+))?/.exec(value) ?? []).slice(1).map((part) => Number(part) || 0);
  const now = parts(version ?? ""), need = parts(least);
  for (let i = 0; i < 3; i++) if ((now[i] ?? 0) !== (need[i] ?? 0)) return (now[i] ?? 0) > (need[i] ?? 0);
  return now.length > 0;
}

export function pushTtl(kind: PushKind) {
  return kind === "messages" || kind === "ai" || kind === "calendar" ? "3600s" : "86400s";
}

export function pushPriority(kind: PushKind) {
  return kind === "messages" || kind === "security" || kind === "money" || kind === "calendar" ? "HIGH" : "NORMAL";
}

/** 3-day window is (now+2d, now+3d]; 1-day window is (now, now+1d]. */
export function subWindow(now: number, endsAt: number): SubWindow | null {
  if (!Number.isFinite(now) || !Number.isFinite(endsAt)) return null;
  if (endsAt > now + 2 * DAY && endsAt <= now + 3 * DAY) return "3d";
  if (endsAt > now && endsAt <= now + DAY) return "1d";
  return null;
}

export function subRef(endsAt: Date) {
  return endsAt.toISOString().slice(0, 10);
}

export function subCopy(product: SubProduct, window: SubWindow) {
  if (product === "vpn") {
    return { title: "VPN", body: window === "1d" ? "VPN закончится завтра" : "VPN закончится через 3 дня", url: "/c/services", id: "sub:vpn" };
  }
  if (product === "mega" && window === "expired") {
    return { title: "MegaDisk", body: "MegaDisk закончился", url: "/disk", id: "sub:mega:expired" };
  }
  if (product === "premium" && window === "expired") {
    return { title: "Премиум", body: "Премиум закончился", url: "/c/shop", id: "sub:premium:expired" };
  }
  if (product === "mega" && window === "3d") {
    return { title: "MegaDisk", body: "MegaDisk: подписка заканчивается через 3 дня", url: "/disk", id: "sub:mega:3d" };
  }
  if (product === "mega") {
    return { title: "MegaDisk", body: "MegaDisk закончится завтра", url: "/disk", id: "sub:mega:1d" };
  }
  if (window === "3d") {
    return { title: "Премиум", body: "Премиум: подписка заканчивается через 3 дня", url: "/c/shop", id: "sub:premium:3d" };
  }
  return { title: "Премиум", body: "Премиум закончится завтра", url: "/c/shop", id: "sub:premium:1d" };
}

export function subKind(product: SubProduct, window: SubWindow) {
  return `${product}_${window}`;
}

export function plainText(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The app loads notification pictures only from this site, and without cookies. */
export function publicNotifyIcon(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (!raw || raw.length > 300) return undefined;
  const path = raw.startsWith("/api/avatar/") ? `https://vvvion.space${raw}` : raw;
  let url: URL;
  try {
    url = new URL(path);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase();
  if (host !== "vvvion.space" && !host.endsWith(".vvvion.space")) return undefined;
  return url.toString();
}

