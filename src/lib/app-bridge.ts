import { getBearerToken } from "@/lib/auth/client";
import { publicNotifyIcon } from "@/lib/social/push-policy";

type NotifyChannel = "messages" | "ai" | "subs" | "player" | "money" | "security" | "system" | "calendar";

type NotifyAction = { title: string; url: string };
type NotifyKind = "ai_ready" | "ai_fail" | "message" | "info";

type VvvionApp = {
  isApp?: boolean;
  version?: string;
  notify?: (payload: {
    id: string;
    channel: NotifyChannel;
    title: string;
    body?: string;
    url?: string;
    onlyWhenBackground?: boolean;
    preview?: string;
    model?: string;
    chat?: string;
    ts?: number;
    icon?: string;
    group?: string;
    actions?: NotifyAction[];
    kind?: NotifyKind;
  }) => boolean;
  cancelNotification?: (id: string) => void;
  requestNotificationPermission?: () => void;
  notificationsEnabled?: () => boolean;
  openNotificationSettings?: () => void;
  getPushToken?: () => string;
  pushAvailable?: () => boolean;
  haptic?: (type?: string) => void;
  perf?: () => { lowEnd?: boolean; reduceMotion?: boolean; hz?: number; ramMb?: number; lowEndActive?: boolean };
  setLowEnd?: (on: boolean) => void;
  pullToRefresh?: (on: boolean) => void;
  share?: (payload: { text?: string; title?: string; url?: string }) => void;
  badge?: (count: number) => void;
  has?: (feature: string) => boolean;
  features?: string[];
  info?: () => { version?: string; versionCode?: number; webView?: string; webViewMajor?: number };
  debugLog?: () => unknown;
  copy?: (text: string) => void;
  openExternal?: (url: string) => boolean;
  /** A document of the site in the viewer of the app (feature "viewFile"). */
  viewFile?: (url: string, name: string) => boolean;
  /** A page with its neighbours in the same viewer (feature "viewSite"). */
  viewSite?: (name: string, entry: string, files: { path: string; url: string }[]) => boolean;
  /** A call to the person of a private chat, on the app's own screen (feature "calls"). */
  startCall?: (roomId: string, video: boolean) => boolean;
  playTrack?: (track: {
    url: string;
    title?: string;
    artist?: string;
    album?: string;
    artwork?: string;
    id?: string;
    positionMs?: number;
    autoplay?: boolean;
    repeat?: "off" | "one" | "all";
    shuffle?: boolean;
  }) => boolean;
  setQueue?: (
    items: { url: string; title?: string; artist?: string; album?: string; artwork?: string; id?: string }[],
    startIndex?: number,
    opts?: { positionMs?: number; autoplay?: boolean; repeat?: "off" | "one" | "all"; shuffle?: boolean },
  ) => boolean;
  play?: () => void;
  pause?: () => void;
  next?: () => void;
  prev?: () => void;
  seek?: (ms: number) => void;
  stop?: () => void;
  setRepeat?: (mode: "off" | "one" | "all") => void;
  setShuffle?: (on: boolean) => void;
  updateMeta?: (meta: { index?: number; title?: string; artist?: string; album?: string; artwork?: string }) => void;
  getState?: () => import("@/lib/player/native").NativePlayerState | null;
  /** Since 4.0.6, announced as the "playerTools" feature. */
  insertTracks?: (items: { url: string; title?: string; artist?: string; album?: string; artwork?: string; id?: string }[], at: number) => void;
  moveTrack?: (from: number, to: number) => void;
  removeTrack?: (index: number) => void;
  jumpTo?: (index: number) => void;
  setSpeed?: (rate: number) => void;
  forgetMusic?: () => void;
  setSound?: (sound: { preset: string; even: boolean }) => void;
  /** Since 4.7.0 (feature "playerScreen"): the app draws the player itself. "full" opens it, "mini" folds it. */
  playerUi?: (mode: "full" | "mini") => void;
  /** Minutes until the music stops; -1 after this track, 0 off. Works with the screen off. */
  setSleep?: (minutes: number) => void;
  /** Since 4.7.0 (feature "toasts"): short notices of the page in the look of the app. */
  toast?: (notice: { id: string; type: string; title: string; text?: string; action?: string; ms?: number; gone?: boolean }) => void;
  setWidgetCity?: (city: string) => void;
  openAppSettings?: () => void;
  checkForUpdates?: () => void;
  diagnostics?: () => unknown;
  widgetSessionChanged?: () => void;
  vpnAvailable?: () => boolean;
  vpnImport?: (url: string) => Promise<{ id?: number; state?: string; accepted: boolean }>;
  savedQueue?: () => { has: boolean; count?: number; index?: number; id?: string; title?: string; artist?: string; positionMs?: number; savedAt?: number };
  restoreQueue?: () => boolean;
};

declare global {
  interface Window {
    VvvionApp?: VvvionApp;
    VvvionDesktop?: VvvionDesktop;
    __vvvionNavigate?: (path: string) => void;
  }
}

type VvvionDesktop = {
  isDesktop: true;
  platform: "windows" | "linux";
  version: string;
  apiVersion: number;
  features: readonly string[];
  has(feature: string): boolean;
  notify(payload: { id: string; title: string; body?: string; onlyWhenBackground?: boolean; url?: string }): Promise<boolean>;
  /** Since 0.5.0, announced as features of the same names. */
  badge?: (count: number) => Promise<boolean>;
  checkUpdates?: () => Promise<boolean>;
  openTorrent(magnet: string): Promise<boolean>;
  importVpn?: (url: string, name?: string) => Promise<boolean>;
  /** Since 0.7.0. The program draws the header itself and shows calls outside the page. */
  bars?: (state: Record<string, unknown> | null) => Promise<boolean>;
  call?: (state: Record<string, unknown> | null) => Promise<boolean>;
  /** Only in Linux: the engine of calls is inside the program. */
  peer?: (op: Record<string, unknown>) => Promise<boolean>;
};

export const isApp = () => typeof navigator !== "undefined" && /vvvionApp\//.test(navigator.userAgent);

/** The system of the desktop program, or null in a browser and on a phone. */
export const desktopSystem = () => (isDesktop() ? (window.VvvionDesktop!.platform === "linux" ? "linux" : "windows") : null);

export const isDesktop = () => typeof window !== "undefined" && window.VvvionDesktop?.isDesktop === true;

export function desktopHas(feature: string): boolean {
  try {
    return isDesktop() && window.VvvionDesktop?.has(feature) === true;
  } catch {
    return false;
  }
}

/** Nobody is looking at the page. In the desktop program a page is never "hidden", even in the tray: there the focus tells. */
export const pageAway = () => document.hidden || (isDesktop() && !document.hasFocus());

export const nativeShell = () => isApp() || isDesktop();

export function appHas(feature: string): boolean {
  if (typeof window === "undefined") return false;
  const app = window.VvvionApp;
  if (!app) return false;
  if (typeof app.has === "function") {
    try {
      return app.has(feature) === true;
    } catch {
      return false;
    }
  }
  if (Array.isArray(app.features)) return app.features.includes(feature);
  return typeof (app as Record<string, unknown>)[feature] === "function";
}

export async function appCopy(text: string): Promise<boolean> {
  if (appHas("copy")) {
    try {
      window.VvvionApp?.copy?.(text);
      return true;
    } catch {
      /* fall through */
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function setWidgetCity(city: string) {
  if (typeof window === "undefined" || !appHas("widgets")) return;
  const clean = Array.from(city)
    .filter((ch) => ch.charCodeAt(0) > 31)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .,'-]{0,59}$/u.test(clean)) return;
  try {
    window.VvvionApp?.setWidgetCity?.(clean);
  } catch {
    /* the shell has gone */
  }
}

export function appBadge(count: number) {
  if (desktopHas("badge")) {
    void window.VvvionDesktop?.badge?.(Math.max(0, Math.floor(count)));
    return;
  }
  if (!isApp() || !appHas("badge")) return;
  if (count > 0 && !appNotificationsEnabled()) return;
  try {
    window.VvvionApp?.badge?.(Math.max(0, Math.floor(count)));
  } catch {
    /* the shell has gone */
  }
}

export async function shareOut(payload: { text?: string; title?: string; url?: string }): Promise<"app" | "native" | "copy" | "cancel"> {
  if (isApp()) {
    try {
      if (appHas("share") && window.VvvionApp?.share) {
        window.VvvionApp.share(payload);
        return "app";
      }
    } catch {
      /* fall through */
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(payload);
      return "native";
    } catch {
      return "cancel";
    }
  }
  const text = payload.url || payload.text || "";
  if (text) {
    await navigator.clipboard.writeText(text);
    return "copy";
  }
  return "cancel";
}

export function appNotify(payload: {
  id: string;
  channel: NotifyChannel;
  title: string;
  body?: string;
  url?: string;
  onlyWhenBackground?: boolean;
  preview?: string;
  model?: string;
  chat?: string;
  ts?: number;
  icon?: string;
  group?: string;
  actions?: NotifyAction[];
  kind?: NotifyKind;
}) {
  if (isDesktop() && desktopHas("notify")) {
    try {
      void window.VvvionDesktop?.notify({
        id: payload.id.slice(0, 80),
        title: payload.title.slice(0, 80),
        body: payload.body?.slice(0, 180),
        onlyWhenBackground: payload.onlyWhenBackground ?? true,
        // Actions on a click exist since 0.5.0; older versions ignore the field.
        ...(payload.url?.startsWith("/") ? { url: payload.url.slice(0, 300) } : {}),
      });
      return true;
    } catch {
      return false;
    }
  }
  if (!isApp()) return false;
  try {
    const icon = payload.icon ? publicNotifyIcon(payload.icon) : undefined;
    const group = payload.group?.trim().slice(0, 80);
    const actions = payload.actions?.slice(0, 2).flatMap((item) => {
      const title = item.title?.trim().slice(0, 24);
      if (!title || typeof item.url !== "string" || !item.url.startsWith("/")) return [];
      return [{ title, url: item.url }];
    });
    return appHas("notify") && !!window.VvvionApp?.notify?.({
      ...payload,
      id: payload.id.slice(0, 80),
      title: payload.title.slice(0, 80),
      body: payload.body?.slice(0, 180),
      preview: payload.preview ? payload.preview.slice(0, 1500) : undefined,
      model: payload.model?.slice(0, 60),
      chat: payload.chat?.slice(0, 80),
      icon,
      group: group || undefined,
      actions: actions?.length ? actions : undefined,
    });
  } catch {
    return false;
  }
}

export function cancelAppNotification(id: string) {
  if (!isApp()) return;
  try {
    window.VvvionApp?.cancelNotification?.(id);
  } catch {
    /* the shell has gone */
  }
}

export function appAskNotifications() {
  if (!isApp()) return;
  try {
    window.VvvionApp?.requestNotificationPermission?.();
  } catch {
    /* ignore */
  }
}

export function appNotificationsEnabled() {
  if (!isApp()) return false;
  try {
    return window.VvvionApp?.notificationsEnabled?.() === true;
  } catch {
    return false;
  }
}

export function appOpenNotificationSettings() {
  if (!isApp()) return;
  try {
    window.VvvionApp?.openNotificationSettings?.();
  } catch {
    /* ignore */
  }
}

function callApp(feature: string, run: () => void): boolean {
  if (!isApp() || !appHas(feature)) return false;
  try {
    run();
    return true;
  } catch {
    return false;
  }
}

export function appOpenSettings(): boolean {
  return callApp("appSettings", () => {
    window.VvvionApp?.openAppSettings?.();
  });
}

export function appCheckUpdates(): boolean {
  if (desktopHas("checkUpdates")) {
    void window.VvvionDesktop?.checkUpdates?.();
    return true;
  }
  return callApp("checkUpdates", () => {
    window.VvvionApp?.checkForUpdates?.();
  });
}

export function appDiagnostics(): unknown {
  if (typeof window === "undefined" || !isApp() || !appHas("diagnostics")) return null;
  try {
    return window.VvvionApp?.diagnostics?.() ?? null;
  } catch {
    return null;
  }
}

export function appWidgetSessionChanged(): boolean {
  return callApp("widgetSession", () => {
    window.VvvionApp?.widgetSessionChanged?.();
  });
}

export type SavedQueue = { has: boolean; count?: number; index?: number; id?: string; title?: string; artist?: string; positionMs?: number; savedAt?: number };

export function appSavedQueue(): SavedQueue | null {
  if (typeof window === "undefined" || !isApp() || !appHas("playerRestore")) return null;
  try {
    const row = window.VvvionApp?.savedQueue?.();
    return row && row.has === true ? row : null;
  } catch {
    return null;
  }
}

export function appRestoreQueue(): boolean {
  if (typeof window === "undefined" || !isApp() || !appHas("playerRestore")) return false;
  try {
    return window.VvvionApp?.restoreQueue?.() === true;
  } catch {
    return false;
  }
}

function authHeaders() {
  const headers = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

let lastToken = "";
let inflight: Promise<void> | null = null;
let showPreview = false;
let bridgeReady = false;
let loggedIn: () => boolean = () => false;

export function messagePreviewOn() {
  return showPreview;
}

export function rememberPreview(value: boolean) {
  showPreview = value;
}

export async function loadPushSettings() {
  try {
    const res = await fetch("/api/push/settings", { method: "GET", credentials: "same-origin", headers: authHeaders() });
    if (!res.ok) return;
    const data = (await res.json()) as { preview?: boolean };
    showPreview = data.preview === true;
  } catch {
    /* offline */
  }
}

export async function registerPushToken(token?: string) {
  if (!isApp()) return;
  const next = token || window.VvvionApp?.getPushToken?.() || "";
  if (!next || next === lastToken) return;
  if (inflight) return inflight;
  inflight = fetch("/api/push/register", {
    method: "POST",
    credentials: "same-origin",
    headers: authHeaders(),
    body: JSON.stringify({ token: next, platform: "android", appVersion: window.VvvionApp?.version ?? "" }),
  })
    .then((res) => {
      if (res.ok) lastToken = next;
    })
    .catch(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function unregisterPushToken() {
  const token = typeof window !== "undefined" ? window.VvvionApp?.getPushToken?.() || lastToken : "";
  lastToken = "";
  if (!token) return;
  await fetch("/api/push/unregister", {
    method: "POST",
    credentials: "same-origin",
    headers: authHeaders(),
    body: JSON.stringify({ token }),
  }).catch(() => undefined);
}

function tryRegister() {
  if (loggedIn()) void registerPushToken();
  if (loggedIn()) void loadPushSettings();
  if (loggedIn()) appWidgetSessionChanged();
}

export function initAppBridge(isLoggedIn: () => boolean) {
  loggedIn = isLoggedIn;
  if (isDesktop()) {
    if (loggedIn()) void loadPushSettings();
    return;
  }
  if (!isApp()) return;
  if (!bridgeReady && typeof window !== "undefined") {
    bridgeReady = true;
    window.addEventListener("vvvion-app-ready", tryRegister);
    window.addEventListener("vvvion-app-push-token", (event) => {
      const token = (event as CustomEvent<{ token?: string }>).detail?.token;
      if (loggedIn()) void registerPushToken(token);
    });
  }
  tryRegister();
}

/** The app calls with its own screen; false: the page does it. */
export function startNativeCall(roomId: string, video: boolean): boolean {
  if (!appHas("calls")) return false;
  try { return window.VvvionApp?.startCall?.(roomId, video) === true; } catch { return false; }
}
