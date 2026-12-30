import { useCallback, useEffect, useRef, useState } from "react";
import { act, settle, type Act, type Career } from "./career";
import { openCareer, syncCareer, type CareerView } from "./career.fn";

type Batch = { batch: string; taps: number; acts: Act[] };
const newBatch = () => { const bytes = crypto.getRandomValues(new Uint8Array(12)); return [...bytes].map((one) => (one % 36).toString(36)).join(""); };

/**
 * The game answers a finger at once by the same rules as the server, and every few seconds the server counts it again.
 * Its answer replaces the sums here; what was tapped while the answer travelled is laid on top.
 */
export function useCareer(onPaid: (vub: number) => void) {
  const [state, setState] = useState<Career | null>(null);
  const [away, setAway] = useState<{ sum: number; ms: number } | null>(null);
  const [trouble, setTrouble] = useState("");
  const live = useRef<Career | null>(null);
  const shift = useRef(0);
  const since = useRef<{ taps: number; acts: Act[] }>({ taps: 0, acts: [] });
  const sent = useRef<Batch | null>(null);
  const busy = useRef(false);
  const soon = useRef<number | null>(null);
  const paid = useRef(onPaid);
  paid.current = onPaid;
  const clock = () => Date.now() + shift.current;
  const show = (next: Career) => { live.current = next; setState(next); };

  const take = useCallback((view: CareerView) => {
    shift.current = view.now - Date.now();
    let next = settle(view.state, clock(), since.current.taps);
    for (const one of since.current.acts) next = act(next, one, clock()) ?? next;
    show(next);
    if (view.vub) paid.current(view.vub);
  }, []);

  const flush = useCallback(async () => {
    if (busy.current || !live.current) return;
    if (!sent.current) {
      if (!since.current.taps && !since.current.acts.length) return;
      sent.current = { batch: newBatch(), ...since.current };
      since.current = { taps: 0, acts: [] };
    }
    busy.current = true;
    try {
      const view = await syncCareer({ data: sent.current });
      sent.current = null;
      take(view);
      setTrouble("");
    } catch (error) {
      // The batch stays with its number: sent again, it is counted once.
      setTrouble(error instanceof Error ? error.message : "offline");
    } finally { busy.current = false; }
  }, [take]);

  const open = useCallback(async () => {
    try {
      const view = await openCareer();
      take(view);
      setTrouble("");
      if (view.away > 0) setAway({ sum: view.away, ms: view.awayFor });
    } catch (error) { setTrouble(error instanceof Error ? error.message : "offline"); }
  }, [take]);

  useEffect(() => {
    void open();
    const tick = window.setInterval(() => { if (live.current && !document.hidden) show(settle(live.current, clock(), 0)); }, 250);
    const sync = window.setInterval(() => void flush(), 7_000);
    const seen = () => { if (document.hidden) void flush(); else if (live.current && clock() - live.current.at > 60_000) void flush().then(open); };
    document.addEventListener("visibilitychange", seen);
    return () => { window.clearInterval(tick); window.clearInterval(sync); if (soon.current) window.clearTimeout(soon.current); document.removeEventListener("visibilitychange", seen); void flush(); };
  }, [open, flush]);

  const tap = useCallback((): Career | null => {
    if (!live.current) return null;
    const next = settle(live.current, clock(), 1);
    if (next.taps === live.current.taps) return null;
    since.current.taps += 1;
    show(next);
    return next;
  }, []);

  const perform = useCallback((one: Act): boolean => {
    if (!live.current) return false;
    const next = act(settle(live.current, clock(), 0), one, clock());
    if (!next) return false;
    since.current.acts.push(one);
    show(next);
    if (soon.current) window.clearTimeout(soon.current);
    soon.current = window.setTimeout(() => void flush(), 300);
    return true;
  }, [flush]);

  return { state, away, trouble, tap, perform, clock, retry: () => (live.current ? flush() : open()), welcome: () => setAway(null) };
}
