export type TaskStatus = "queued" | "running" | "waiting" | "done" | "failed" | "stopped";
export const ACTIVE_STATUSES: readonly TaskStatus[] = ["queued", "running", "waiting"];

export type PlanItem = { title: string; status: "todo" | "doing" | "done" };

export type TaskStep = {
  id: string;
  /** Machine name; the interface writes the words in the reader's language. */
  tool: string;
  detail?: string;
  status: "running" | "done" | "error" | "waiting";
  at: number;
  ms?: number;
  /** One short line about the result: "6 sources", an error text. */
  note?: string;
  /** A helper's own steps point at the step that started the helper. */
  parent?: string;
  links?: { title: string; url: string }[];
  image?: string;
};

export type TaskQuestion =
  | { id: string; kind: "image_model"; prompt: string; options: { id: string; label: string }[] }
  | { id: string; kind: "approve"; tool: string; lines: string[] }
  | { id: string; kind: "ask"; title: string; options: string[] };

export type TaskAnswer = { questionId: string; choice?: string; text?: string };
export type TaskFile = { id: string; name: string; url?: string; folder?: true };
export type TaskSource = { title: string; url: string; snippet: string };

/** What the browser may see. The model's working history never leaves the server. */
export type TaskView = {
  id: string;
  chatId: string;
  messageId: string;
  title: string;
  status: TaskStatus;
  plan: PlanItem[];
  steps: TaskStep[];
  question: TaskQuestion | null;
  result: string;
  error: string;
  images: string[];
  files: TaskFile[];
  sources: TaskSource[];
  next: string[];
  canResume: boolean;
  tokens: number;
  rev: number;
  createdAt: number;
  finishedAt: number | null;
};

export type TaskSummary = Pick<TaskView, "id" | "chatId" | "title" | "status" | "createdAt" | "finishedAt"> & { done: number; total: number; tool: string };

/** The reply that stands in the chat until the result arrives. */
export const TASK_PLACEHOLDER = {
  ru: "Взялся за задание. Результат появится здесь.",
  en: "Working on it. The result will appear here.",
  kk: "Тапсырманы бастадым. Нәтижесі осында шығады.",
} as const;

export function isTaskPlaceholder(text: string): boolean {
  const value = text.trim();
  return Object.values(TASK_PLACEHOLDER).some((item) => item === value);
}

export const TASK_ID = /^[a-f0-9-]{36}$/;
