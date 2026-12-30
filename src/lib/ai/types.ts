import type { FreeChatQuota } from "./free-chat-quota";
import type { ChatReaction } from "./question-like";
import type { TaskView } from "./tasks/types";
import type { SearchProvider, SearchSummary } from "./search-types";
export type ProviderKind = "builtin" | "custom";

export type HeaderPair = {
  id: string;
  name: string;
  value: string;
};

export type Provider = {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  extraHeaders: HeaderPair[];
  nativeTools?: boolean;
  chatPath: string;
  models: string[];
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number | null;
  imageModel?: string;
};

export type Usage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  reasoning_tokens?: number;
  cached_tokens?: number;
};

export type Source = {
  engine?: SearchProvider;
  publishedAt?: string;
  title: string;
  url: string;
  snippet: string;
};

export type ChatFile = {
  id: string;
  name: string;
  mime: string;
  kind: "image" | "text" | "audio" | "file";
  dataUrl?: string;
  text?: string;
  url?: string;
  size?: number;
};

export type ChatPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  liked?: boolean;
  praised?: boolean;
  reactions?: ChatReaction[];
  modelReaction?: ChatReaction;
  replyToUserId?: string;
  createdAt: number;
  model?: string;
  modelLabel?: string;
  providerName?: string;
  usage?: Usage;
  error?: string;
  freeQuota?: FreeChatQuota;
  stopped?: boolean;
  truncated?: boolean;
  live?: boolean;
  /** Only while streaming: the reply will arrive as a voice message. */
  voicing?: boolean;
  sync?: number;
  image?: boolean;
  web?: boolean;
  calc?: boolean;
  clock?: boolean;
  brief?: boolean;
  translate?: boolean;
  ask?: boolean;
  scenario?: boolean;
  imageUrl?: string;
  sources?: Source[];
  search?: SearchSummary;
  files?: ChatFile[];
  reasoning?: string;
  steps?: { id: string; tool: string; label: string; detail?: string; status: "running" | "done" | "error" }[];
  /** A long job of the agent: its card loads the live state by this id. */
  taskId?: string;
  /** Only in a published copy: the record of the job as it was then. */
  task?: TaskView;
  /** The person asked for a job, not for an ordinary reply. */
  job?: boolean;
};

export type Chat = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  unread?: boolean;
  /** Messages that were deleted: their ids travel with the conversation, so an old copy cannot bring them back. */
  gone?: string[];
  /** On this device only: the state of the account this copy has seen. */
  rev?: number;
};

export type ThemeMode = "dark" | "light";

export type ChatTurn = {
  role: "user" | "assistant" | "system";
  content: string | ChatPart[];
  reasoning?: string;
};
