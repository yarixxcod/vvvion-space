import { useEffect, useRef } from "react";
import { pushBackLayer } from "@/lib/app-back";

type CircleState = {
  vvCircle?: 1 | "local";
  vvNest?: string;
  vvNestDepth?: number;
  vvNestPath?: string;
};
let nextToken = 0;

function path() { return location.pathname + location.search; }
function depth(state: CircleState | null): number {
  return state?.vvNest && state.vvNestPath === path() ? state.vvNestDepth ?? 0 : 0;
}

/** Derive depth from the actual history entry, not from mounted components. */
export function circleExitDelta() {
  if (typeof history === "undefined") return 0;
  const state = history.state as CircleState | null;
  // A directly opened service can have no same-app entry underneath it. Its
  // caller must navigate back to the chat rather than leave the site.
  return state?.vvCircle === 1 ? depth(state) + 1 : 0;
}

/** Push one history entry while a circle sub-screen is open. Back closes it. */
export function useCircleNest(active: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!active) return;
    let fromPop = false;
    let pushed = false;
    let token = "";
    let nestDepth = 0;
    const openedAt = path();
    let off = () => {};
    const timer = window.setTimeout(() => {
      if (path() !== openedAt) return;
      const prev = history.state && typeof history.state === "object" ? history.state as CircleState : {};
      token = `n${Date.now()}-${++nextToken}`;
      nestDepth = depth(prev) + 1;
      history.pushState({ ...prev, vvCircle: prev.vvCircle ?? "local", vvNest: token, vvNestDepth: nestDepth, vvNestPath: openedAt }, "");
      pushed = true;
      off = pushBackLayer(() => {
        if ((history.state as CircleState | null)?.vvNest === token && path() === openedAt) history.back();
        else closeRef.current();
      });
    }, 0);
    const onPop = () => {
      if (!pushed || fromPop) return;
      const state = history.state as CircleState | null;
      // Popping an inner layer returns to this layer, not past it.
      if (state?.vvNest === token || path() === openedAt && depth(state) > nestDepth) return;
      fromPop = true;
      off();
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
      off();
      // If a router transition already left this URL, never chase the old
      // entry with an extra Back after the new section mounted.
      if (pushed && !fromPop && path() === openedAt && (history.state as CircleState | null)?.vvNest === token) history.back();
    };
  }, [active]);
}
