import { isChatReaction } from "./question-like";
import type { ChatFile, ChatMessage, Source } from "@/lib/ai/types";
import type { FaceVariant } from "@/components/yaronetic/model-face";
import type { PetLook } from "@/lib/pet/look.server";
import type { TaskFile, TaskStep, TaskView } from "@/lib/ai/tasks/types";
import { cleanSearchSummary } from "@/lib/ai/search-types";
import { asChatFilePath, asDiskPath, withChatShare } from "@/lib/social/disk-path";

const MAX_MESSAGES = 120;
const MAX_JSON = 4_000_000;
const TASK_ID = /^[a-f0-9-]{36}$/;

/** Who answered: the look, the character and the name the author chose. */
export type SharedHost = { look: PetLook["code"] | null; face: FaceVariant; persona: string; name: string };
export type SharedChat = {
  title: string;
  createdAt: number;
  messages: ChatMessage[];
  host: SharedHost;
};

const words = (value: unknown, most: number) => (typeof value === "string" ? value.trim().slice(0, most) : "");
const amount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
/** An address in a published copy: a file of the author or a page of the web, nothing else. */
const publicUrl = (value: unknown) => {
  if (typeof value !== "string" || value.length > 2_000) return "";
  return asChatFilePath(value) ?? (value.startsWith("https://") ? value : "");
};

/** The record of a finished job: its plan, steps and files. Questions, answers that wait and the budget stay with the author. */
export function publicTask(value: unknown): TaskView | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<TaskView>;
  if (typeof raw.id !== "string" || !TASK_ID.test(raw.id)) return null;
  const list = (rows: unknown, most: number) => (Array.isArray(rows) ? rows.slice(0, most).filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object") : []);
  const steps = list(raw.steps, 300).flatMap((row): TaskStep[] => {
    if (!words(row.id, 80) || !words(row.tool, 80)) return [];
    const image = publicUrl(row.image), links = list(row.links, 12).flatMap((link) => (/^https?:\/\//.test(words(link.url, 500)) ? [{ title: words(link.title, 160), url: words(link.url, 500) }] : []));
    return [{ id: words(row.id, 80), tool: words(row.tool, 80), status: row.status === "done" ? "done" : "error", at: amount(row.at),
      ...(words(row.detail, 500) ? { detail: words(row.detail, 500) } : {}), ...(row.ms !== undefined ? { ms: amount(row.ms) } : {}), ...(words(row.note, 300) ? { note: words(row.note, 300) } : {}),
      ...(words(row.parent, 80) ? { parent: words(row.parent, 80) } : {}), ...(links.length ? { links } : {}), ...(image ? { image } : {}) }];
  });
  const files = list(raw.files, 40).flatMap((row): TaskFile[] => {
    const name = words(row.name, 160), url = publicUrl(row.url);
    return name ? [{ id: words(row.id, 80) || name, name, ...(url ? { url } : {}), ...(row.folder === true ? { folder: true as const } : {}) }] : [];
  });
  return {
    id: raw.id, chatId: "", messageId: "", title: words(raw.title, 200), status: raw.status === "done" ? "done" : raw.status === "failed" ? "failed" : "stopped",
    plan: list(raw.plan, 40).flatMap((row) => (words(row.title, 200) ? [{ title: words(row.title, 200), status: row.status === "done" ? "done" as const : "todo" as const }] : [])),
    steps, question: null, result: "", error: words(raw.error, 40), images: [], files, sources: [], next: [], canResume: false, tokens: 0, rev: 0,
    createdAt: amount(raw.createdAt), finishedAt: raw.finishedAt ? amount(raw.finishedAt) : null,
  };
}

export function asPublicMessage(value: unknown): ChatMessage | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<ChatMessage>;
  if (raw.role !== "user" && raw.role !== "assistant") return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  const content = typeof raw.content === "string" ? raw.content.slice(0, 200_000) : "";
  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : Date.now();
  const message: ChatMessage = {
    id: raw.id.slice(0, 80),
    role: raw.role,
    content,
    createdAt,
  };
  if (typeof raw.model === "string") message.model = raw.model.slice(0, 80);
  if (typeof raw.modelLabel === "string" && raw.modelLabel.trim())
    message.modelLabel = raw.modelLabel.trim().slice(0, 48);
  if (typeof raw.providerName === "string") message.providerName = raw.providerName.slice(0, 48);
  if (typeof raw.error === "string" && raw.error.trim())
    message.error = raw.error.trim().slice(0, 300);
  if (raw.stopped) message.stopped = true;
  if (raw.praised === true) message.praised = true;
  if (raw.role === "assistant") {
    if (isChatReaction(raw.modelReaction)) message.modelReaction = raw.modelReaction;
    if (typeof raw.replyToUserId === "string" && /^[A-Za-z0-9-]{8,80}$/.test(raw.replyToUserId)) message.replyToUserId = raw.replyToUserId;
  }
  if (raw.role === "assistant") {
    // The number of a job is asked for its record on the server and never leaves it.
    if (typeof raw.taskId === "string" && TASK_ID.test(raw.taskId)) message.taskId = raw.taskId;
    const task = publicTask(raw.task);
    if (task) message.task = task;
  }
  if (raw.truncated) message.truncated = true;
  if (raw.image) message.image = true;
  if (raw.web) message.web = true;
  const search = cleanSearchSummary(raw.search);
  if (search) message.search = search;
  if (typeof raw.imageUrl === "string") {
    const disk = asDiskPath(raw.imageUrl);
    if (disk) message.imageUrl = disk;
    else if (raw.imageUrl.startsWith("https://") && raw.imageUrl.length < 8000)
      message.imageUrl = raw.imageUrl;
  }
  if (!message.content && !message.imageUrl && raw.image) message.content = "Картинка";
  if (typeof raw.reasoning === "string" && raw.reasoning.trim()) {
    message.reasoning = raw.reasoning.trim().slice(0, 4_000);
  }
  if (raw.role === "assistant" && Array.isArray(raw.steps)) {
    const steps = new Map<string, NonNullable<ChatMessage["steps"]>[number]>();
    for (const value of raw.steps.slice(0, 200)) {
      if (!value || typeof value !== "object") continue;
      const step = value as Record<string, unknown>;
      if (
        typeof step.id !== "string" ||
        !step.id.trim() ||
        typeof step.tool !== "string" ||
        typeof step.label !== "string" ||
        !["running", "done", "error"].includes(String(step.status))
      )
        continue;
      const item: NonNullable<ChatMessage["steps"]>[number] = {
        id: step.id.slice(0, 80),
        tool: step.tool.slice(0, 80),
        label: step.label.slice(0, 200),
        status: step.status === "done" ? "done" : "error",
      };
      if (typeof step.detail === "string") item.detail = step.detail.slice(0, 500);
      if (step.status === "running") item.label += " (не завершено)";
      steps.set(item.id, item);
    }
    if (steps.size) message.steps = [...steps.values()];
  }
  if (Array.isArray(raw.sources)) {
    const sources = raw.sources.slice(0, 6).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const source = item as Partial<Source>;
      const title = typeof source.title === "string" ? source.title.slice(0, 160) : "";
      const url = typeof source.url === "string" ? source.url.slice(0, 500) : "";
      const snippet = typeof source.snippet === "string" ? source.snippet.slice(0, 240) : "";
      if (!title || !/^https?:\/\//.test(url)) return [];
      return [{ title, url, snippet }];
    });
    if (sources.length) message.sources = sources;
  }
  if (Array.isArray(raw.files)) {
    const files = raw.files.slice(0, 10).flatMap((item, index) => {
      if (!item || typeof item !== "object") return [];
      const file = item as Partial<ChatFile>;
      const name = typeof file.name === "string" ? file.name.slice(0, 80) : "";
      if (
        !name ||
        (file.kind !== "image" &&
          file.kind !== "text" &&
          file.kind !== "audio" &&
          file.kind !== "file")
      )
        return [];
      const next: ChatFile = {
        id: typeof file.id === "string" ? file.id.slice(0, 80) : name,
        name,
        mime: typeof file.mime === "string" ? file.mime.slice(0, 80) : "",
        kind: file.kind,
      };
      if (typeof file.url === "string") {
        const kept = asChatFilePath(file.url);
        if (kept) next.url = kept;
      }
      if (typeof file.size === "number" && file.size > 0) next.size = Math.round(file.size);
      if (typeof file.text === "string" && !next.url) next.text = file.text.slice(0, 8_000);
      // A shared page has a size cap: the first pictures travel whole, the rest as names.
      if (
        index < 4 &&
        file.kind === "image" &&
        typeof file.dataUrl === "string" &&
        file.dataUrl.startsWith("data:image/") &&
        file.dataUrl.length < 180_000
      ) {
        next.dataUrl = file.dataUrl;
      }
      if (file.kind === "audio" && !next.url) return [];
      return [next];
    });
    if (files.length) message.files = files;
  }
  if (
    !message.content &&
    !message.imageUrl &&
    !message.files?.length &&
    !message.error &&
    !message.steps?.length &&
    !message.taskId &&
    !message.task
  )
    return null;
  return message;
}

export function asPublicChat(value: unknown): { title: string; messages: ChatMessage[] } {
  if (!value || typeof value !== "object") throw new Error("Не удалось подготовить диалог");
  const raw = value as { title?: unknown; messages?: unknown };
  const title =
    typeof raw.title === "string" && raw.title.trim() ? raw.title.trim().slice(0, 80) : "Диалог";
  const messages = Array.isArray(raw.messages)
    ? raw.messages
        .map(asPublicMessage)
        .filter((item): item is ChatMessage => item !== null)
        .slice(-MAX_MESSAGES)
    : [];
  if (!messages.length) throw new Error("В диалоге пока нечего отправлять");
  return { title, messages };
}

/** The copy as it is stored. Too large a one is refused in plain words. */
export function packed(messages: ChatMessage[]): string {
  const text = JSON.stringify(messages.map(({ taskId: _taskId, ...message }) => message));
  if (text.length > MAX_JSON) throw new Error("Диалог слишком большой для ссылки");
  return text;
}

export function parseMessages(value: unknown): ChatMessage[] {
  const source = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!Array.isArray(source)) return [];
  return source.map(asPublicMessage).filter((item): item is ChatMessage => item !== null);
}

/** Files of the author open by the address of the copy: in the files of messages, in jobs and in links of answers. */
export function exposeSharedMedia(messages: ChatMessage[], token: string): ChatMessage[] {
  const known = new Set<string>();
  const open = (url: string) => {
    const path = asChatFilePath(url);
    if (path) known.add(path);
    return path ? withChatShare(path, token) : url;
  };
  const ready = messages.map(({ taskId: _taskId, ...message }) => ({
    ...message,
    ...(message.imageUrl ? { imageUrl: open(message.imageUrl) } : {}),
    ...(message.files ? { files: message.files.map((file) => (file.url ? { ...file, url: open(file.url) } : file)) } : {}),
    ...(message.task ? { task: { ...message.task, files: message.task.files.map((file) => (file.url ? { ...file, url: open(file.url) } : file)), steps: message.task.steps.map((step) => (step.image ? { ...step, image: open(step.image) } : step)) } } : {}),
  }));
  // A link in the words of an answer opens too, but only to a file that belongs to this copy.
  return ready.map((message) => (known.size && message.content.includes("/api/")
    ? { ...message, content: message.content.replace(/(?:https:\/\/(?:www\.)?vvvion\.space)?(\/api\/(?:disk|circle-file)\/[A-Za-z0-9_-]{8,80})(?![A-Za-z0-9_?-])/g, (whole, path: string) => (known.has(path) ? withChatShare(path, token) : whole)) }
    : message));
}
