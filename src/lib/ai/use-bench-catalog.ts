import { useEffect, useSyncExternalStore } from "react";
import type { AiBenchCatalog } from "./bench-types";

type State = { data?: AiBenchCatalog; loading: boolean; error: boolean };
const INITIAL: State = { loading: false, error: false };
const CACHE_MS = 5 * 60_000;
const ERROR_RETRY_MS = 30_000;
let snapshot = INITIAL;
let updated = 0;
let failed = 0;
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(next: State) {
  snapshot = next;
  for (const listener of listeners) listener();
}

async function request() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18_000);
  try {
    const response = await fetch("/api/ai-bench", {
      credentials: "omit",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw Error("Benchmark catalog unavailable");
    const value: unknown = await response.json();
    if (!value || typeof value !== "object" || !("models" in value) || !Array.isArray(value.models) ||
        !("source" in value) || !value.source) throw Error("Invalid benchmark catalog");
    updated = Date.now();
    failed = 0;
    update({ data: value as AiBenchCatalog, loading: false, error: false });
  } catch {
    failed = Date.now();
    update({ data: snapshot.data, loading: false, error: true });
  } finally {
    clearTimeout(timeout);
  }
}

function refresh(force = false) {
  if (pending || !force && (Date.now() - updated < CACHE_MS || Date.now() - failed < ERROR_RETRY_MS)) return;
  pending = Promise.resolve().then(request).finally(() => { pending = undefined; });
  update({ data: snapshot.data, loading: true, error: false });
}

const retry = () => refresh(true);

/** One same-origin public catalog shared by the service and all open model pickers. */
export function useAiBenchCatalog(enabled = true) {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => INITIAL);
  useEffect(() => {
    if (!enabled) return;
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, CACHE_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [enabled]);
  return { ...state, loading: state.loading || enabled && !state.data && !state.error, retry };
}
