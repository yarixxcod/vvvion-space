import type { AgentWire } from "../agent-context.ts";
import type { PlanItem, TaskAnswer, TaskFile, TaskQuestion, TaskSource } from "./types.ts";

export type TaskCall = { id: string; name: string; args: string; started?: true; approved?: true; result?: string };

/** Everything a stopped server needs to carry on. Stored after every round. */
export type TaskState = {
  wire: AgentWire[];
  pending: TaskCall[];
  known: string[];
  /** Private files or the calendar were read: from now on nothing may be sent to an address the task did not find itself. */
  privateRead: boolean;
  /** Facts from the person's memory are in the history. Outside services may work, unknown addresses may not. */
  memory: boolean;
  imageModel: string;
  drawn: number;
  searches: number;
  reads: number;
  helpers: number;
  rounds: number;
  reviewed: boolean;
  nudged: boolean;
  plain: boolean;
  failures: number;
  seen: Record<string, number>;
  /** Events the job has seen: the form names what will be changed, and an unseen event is not touched. */
  events?: Record<string, string>;
  /** Who exactly was on the form: a namesake added a minute later does not get the message. */
  people?: Record<string, string>;
  /** The person has let this job look into the conversations. */
  chats?: true;
};

export const LIMITS = { rounds: 40, images: 4, searches: 24, reads: 30, helpers: 6, perCall: 3, helperRounds: 7, steps: 240, plan: 12, known: 400 } as const;

export function freshState(wire: AgentWire[], known: string[], privateRead: boolean, memory = false): TaskState {
  return { wire, pending: [], known, privateRead, memory, imageModel: "", drawn: 0, searches: 0, reads: 0, helpers: 0, rounds: 0, reviewed: false, nudged: false, plain: false, failures: 0, seen: {} };
}

export function clip(value: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex -- model output goes to the interface
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parsePlan(value: unknown): PlanItem[] {
  const raw = value && typeof value === "object" ? (value as { steps?: unknown }).steps : null;
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, LIMITS.plan).flatMap((item): PlanItem[] => {
    const row = typeof item === "string" ? { title: item } : item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const title = clip(row && ("title" in row ? row.title : (row as Record<string, unknown>).task), 120);
    if (!title) return [];
    const status = (row as { status?: unknown }).status;
    const done = status === "done" || status === "completed" || (row as { completed?: unknown }).completed === true;
    return [{ title, status: done ? "done" : status === "doing" || status === "in_progress" ? "doing" : "todo" }];
  });
}

const URL_IN_TEXT = /https:\/\/[^\s<>"'`\\)\]}]+/gu;
export function urlsIn(text: string): string[] {
  const out = new Set<string>();
  for (const [found] of text.matchAll(URL_IN_TEXT)) {
    const url = plainUrl(found.replace(/[.,;:!?]+$/u, ""));
    if (url) out.add(url);
    if (out.size >= 60) break;
  }
  return [...out];
}

export function plainUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2_000) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** A page can tell the model to put private text into an address. So once something private is in the
 * history, only addresses that search results, pages or the person gave verbatim may be opened. */
export function mayOpen(url: string, state: Pick<TaskState, "known" | "privateRead" | "memory">): boolean {
  const clean = plainUrl(url);
  if (!clean) return false;
  if (state.known.includes(clean)) return true;
  return !state.privateRead && !state.memory && !new URL(clean).search && clean.length <= 160;
}

export function remember(state: TaskState, urls: readonly string[]) {
  for (const raw of urls) {
    const url = plainUrl(raw);
    if (url && !state.known.includes(url)) state.known.push(url);
  }
  if (state.known.length > LIMITS.known) state.known.splice(0, state.known.length - LIMITS.known);
}

/** Old tool replies shrink to an excerpt: the latest ones matter, and every round pays for the whole history. */
export function pruneWire(wire: AgentWire[], keep = 5, excerpt = 900): AgentWire[] {
  const tools = wire.flatMap((item, index) => (item.role === "tool" ? [index] : []));
  const old = new Set(tools.slice(0, -keep));
  const last = tools[tools.length - keep] ?? 0;
  return wire.map((item, index) => {
    if (old.has(index) && typeof item.content === "string" && item.content.length > excerpt + 80)
      return { ...item, content: JSON.stringify({ excerpt: item.content.slice(0, excerpt), note: "Старый результат сокращён. Нужны подробности — вызови инструмент снова." }) };
    // Long file texts in old calls are already on the disk.
    if (index < last && Array.isArray(item.tool_calls)) {
      let cut = false;
      const calls = item.tool_calls.map((call) => {
        const fn = (call as { function?: { name?: string; arguments?: string } }).function;
        if (!fn?.arguments || fn.arguments.length <= 1_500) return call;
        cut = true;
        return { ...(call as object), function: { ...fn, arguments: JSON.stringify({ omitted: `${fn.arguments.length} знаков` }) } };
      });
      if (cut) return { ...item, tool_calls: calls };
    }
    return item;
  });
}

export function answerResult(question: TaskQuestion, answer: TaskAnswer): { ok: boolean; choice: string; text: string } | null {
  if (answer.questionId !== question.id) return null;
  const text = typeof answer.text === "string" ? answer.text.trim().slice(0, 1_000) : "";
  const choice = typeof answer.choice === "string" ? answer.choice : "";
  if (question.kind === "ask") {
    const picked = question.options.includes(choice) ? choice : "";
    return picked || text ? { ok: true, choice: picked, text: text || picked } : null;
  }
  if (choice === "no") return { ok: false, choice: "", text: "" };
  if (question.kind === "approve") return choice === "yes" ? { ok: true, choice, text: "" } : null;
  return question.options.some((item) => item.id === choice) ? { ok: true, choice, text: "" } : null;
}

export function taskTitle(goal: string): string {
  const line = clip(goal.split(/(?:^|\n\n)(?:Файл «|Приложен файл «)/u, 1)[0], 400);
  const short = line.length <= 70 ? line : `${line.slice(0, 70).replace(/\s+\S*$/u, "")}…`;
  return short || "Задание";
}

export function addFiles(list: TaskFile[], more: readonly TaskFile[]) {
  for (const file of more) if (file.id && !list.some((item) => item.id === file.id)) list.push(file);
  if (list.length > 40) list.splice(40);
}

export function addSources(list: TaskSource[], more: readonly TaskSource[]) {
  for (const source of more) if (source.title && !list.some((item) => item.url === source.url)) list.push(source);
  if (list.length > 40) list.splice(40);
}

/** Sources the answer really cites come first. */
export function citedSources(list: readonly TaskSource[], text: string): TaskSource[] {
  const cited = list.filter((item) => text.includes(item.url));
  return (cited.length ? cited : list).slice(0, 6);
}

export function parseReview(text: string): { ok: boolean; issues: string[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  try {
    const data = JSON.parse(text.slice(start, end + 1)) as { ok?: unknown; issues?: unknown };
    const issues = Array.isArray(data.issues) ? data.issues.map((item) => clip(item, 300)).filter(Boolean).slice(0, 5) : [];
    return { ok: data.ok !== false || !issues.length, issues };
  } catch {
    // A checker that cannot answer in the right form must not block a finished result.
    return { ok: true, issues: [] };
  }
}
