import { isApp } from "@/lib/app-bridge";
import { getBearerToken } from "@/lib/auth/client";
import { windowsShellFrom } from "@/lib/desktop-shell";

const URL_ = "/api/push/settings?channel=browser";
/** Account that switched notifications on in this browser. */
const OWNER = "vvvion.push.owner";
export type PushProblem = "denied" | "service" | "server";
export class PushError extends Error {
  constructor(public readonly problem: PushProblem) { super(problem); }
}

export function pushSupported() {
  return typeof window !== "undefined" && window.isSecureContext && !isApp() && !windowsShellFrom(navigator.userAgent, window.VvvionDesktop) &&
    "Notification" in window && "serviceWorker" in navigator && "PushManager" in window &&
    /(?:Chrome|Chromium)\//.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent);
}

export async function pushSettings(action?: "status" | "enable" | "disable" | "test", subscription?: PushSubscription) {
  const headers = new Headers({ "content-type": "application/json" });
  const token = getBearerToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const data = subscription?.toJSON();
  const response = await fetch(URL_, {
    method: action ? "PUT" : "GET", credentials: "same-origin", cache: "no-store", headers,
    body: action ? JSON.stringify({ action, endpoint: subscription?.endpoint, ...(action === "enable" ? data?.keys : {}) }) : undefined,
  });
  if (!response.ok) throw new PushError("server");
  return (await response.json()) as { publicKey?: string | null; enabled?: boolean; sent?: boolean };
}

export async function currentPush() {
  return (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription() ?? null;
}

const bytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

async function subscribe(key: string) {
  try {
    await navigator.serviceWorker.register("/sw.js");
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("worker-timeout")), 15_000)),
    ]);
    const wanted = bytes(key);
    let subscription = await reg.pushManager.getSubscription();
    const existing = subscription?.options.applicationServerKey;
    if (subscription && (!existing || new Uint8Array(existing).toString() !== wanted.toString())) {
      await subscription.unsubscribe();
      subscription = null;
    }
    return subscription ?? await reg.pushManager.subscribe({ applicationServerKey: wanted, userVisibleOnly: true });
  } catch { throw new PushError("service"); }
}

/** Must be called straight from a tap: the permission question comes before any network wait. */
export async function enablePush(key: string, userId: string) {
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") throw new PushError("denied");
  const subscription = await subscribe(key);
  if (!(await pushSettings("enable", subscription)).enabled) throw new PushError("server");
  try { localStorage.setItem(OWNER, userId); } catch { /* private mode */ }
}

export async function disablePush() {
  try { localStorage.removeItem(OWNER); } catch { /* private mode */ }
  const reg = await navigator.serviceWorker.getRegistration("/");
  const subscription = await reg?.pushManager.getSubscription();
  if (subscription) {
    await pushSettings("disable", subscription);
    await subscription.unsubscribe().catch(() => false);
  }
  for (const notice of await reg?.getNotifications().catch(() => []) ?? []) {
    if (notice.tag.startsWith("vvvion-browser:")) notice.close();
  }
}

/** A subscription belongs to one sign-in. After signing in again the same person
 * keeps getting notifications without visiting the settings. */
export async function renewPush(key: string, userId: string) {
  let owner: string | null = null;
  try { owner = localStorage.getItem(OWNER); } catch { return; }
  if (owner !== userId || Notification.permission !== "granted") return;
  const existing = await currentPush();
  if (existing && (await pushSettings("status", existing)).enabled) return;
  await enablePush(key, userId);
}
