import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskAnswer, TaskSummary, TaskView } from "@/lib/ai/tasks/types";

export const TASKS_EVENT = "vvvion:agent-tasks";
export const announceTasks = () => window.dispatchEvent(new Event(TASKS_EVENT));

async function post(body: Record<string, unknown>): Promise<string> {
  try {
    const response = await fetch("/api/agent-task", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return "";
    return ((await response.json().catch(() => ({}))) as { message?: string }).message || String(response.status);
  } catch {
    return "network";
  }
}

/** Keeps one job fresh while it is on the screen. A finished job is read once. */
export function useAgentTask(id: string) {
  const [task, setTask] = useState<TaskView | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = useRef<TaskView | null>(null);
  const kick = useRef<() => void>(() => undefined);
  useEffect(() => {
    let gone = false;
    let timer = 0;
    let round = 0;
    let quiet = 0;
    current.current = null;
    setTask(null);
    setMissing(false);
    const load = async () => {
      window.clearTimeout(timer);
      const mine = ++round;
      const known = current.current;
      let wait = 6_000;
      try {
        const response = await fetch(`/api/agent-task?id=${id}${known ? `&rev=${known.rev}` : ""}`, { credentials: "same-origin" });
        if (gone || mine !== round) return;
        if (response.status === 404 || response.status === 401) { setMissing(true); return; }
        if (response.ok) {
          const data = (await response.json()) as { task?: TaskView; same?: true };
          if (gone || mine !== round) return;
          if (data.task) { current.current = data.task; setTask(data.task); quiet = 0; } else quiet += 1;
          const status = current.current?.status;
          if (status === "queued" || status === "running") wait = Math.min(1_400 + quiet * 300, 4_000);
          else if (status === "waiting") wait = 8_000;
          else return;
        }
      } catch { /* the connection comes back by itself */ }
      if (!gone && mine === round && document.visibilityState === "visible") timer = window.setTimeout(load, wait);
    };
    const wake = () => {
      const status = current.current?.status;
      if (document.visibilityState === "visible" && (!status || status === "queued" || status === "running" || status === "waiting")) void load();
    };
    kick.current = () => void load();
    void load();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => { gone = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [id]);
  const act = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    const error = await post({ id, ...body });
    setBusy(false);
    kick.current();
    announceTasks();
    return error;
  }, [id]);
  return {
    task, missing, busy,
    stop: useCallback(() => act({ action: "stop" }), [act]),
    resume: useCallback(() => act({ action: "resume" }), [act]),
    answer: useCallback((answer: TaskAnswer) => act({ action: "answer", ...answer }), [act]),
  };
}

const isOpen = (task: TaskSummary) => task.status === "queued" || task.status === "running" || task.status === "waiting";

/** The person's recent jobs. Asks the server regularly only while one of them is open. */
export function useAgentTasks(enabled: boolean, onChange: (task: TaskSummary) => void) {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const before = useRef<Map<string, TaskSummary["status"]> | null>(null);
  const report = useRef(onChange);
  report.current = onChange;
  useEffect(() => {
    before.current = null;
    setTasks([]);
    if (!enabled) return;
    let gone = false;
    let timer = 0;
    let round = 0;
    const load = async () => {
      window.clearTimeout(timer);
      const mine = ++round;
      let again = false;
      try {
        const response = await fetch("/api/agent-task", { credentials: "same-origin" });
        if (gone || mine !== round) return;
        if (response.ok) {
          const list = ((await response.json()) as { tasks: TaskSummary[] }).tasks;
          if (gone || mine !== round) return;
          const old = before.current;
          before.current = new Map(list.map((item) => [item.id, item.status]));
          setTasks(list);
          again = list.some(isOpen);
          if (old) for (const item of list) {
            const was = old.get(item.id);
            if (was && was !== item.status && ["waiting", "done", "failed"].includes(item.status)) report.current(item);
          }
        }
      } catch { again = true; }
      if (again && !gone && document.visibilityState === "visible") timer = window.setTimeout(load, 5_000);
    };
    const wake = () => { if (document.visibilityState === "visible" && (!before.current || [...before.current.values()].some((status) => status === "queued" || status === "running" || status === "waiting"))) void load(); };
    const refresh = () => void load();
    void load();
    window.addEventListener(TASKS_EVENT, refresh);
    document.addEventListener("visibilitychange", wake);
    return () => { gone = true; window.clearTimeout(timer); window.removeEventListener(TASKS_EVENT, refresh); document.removeEventListener("visibilitychange", wake); };
  }, [enabled]);
  return { tasks, open: tasks.filter(isOpen) };
}

export const stopAgentTask = async (id: string) => { const error = await post({ id, action: "stop" }); announceTasks(); return error; };
