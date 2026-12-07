import type { Chat } from "./types";
import type { Lang } from "@/lib/i18n";
import { peelModelReaction } from "./question-like";
import { exportChatCards } from "./chat-cards";

const labels = {
  ru: { emptyTitle: "Диалог VVVion", user: "Вы", assistant: "Ассистент", unavailable: "[Встроенная карточка недоступна]" },
  en: { emptyTitle: "VVVion chat", user: "You", assistant: "Assistant", unavailable: "[Inline visual unavailable]" },
  kk: { emptyTitle: "VVVion диалогі", user: "Сіз", assistant: "Көмекші", unavailable: "[Кірістірілген карточка қолжетімсіз]" },
} satisfies Record<Lang, { emptyTitle: string; user: string; assistant: string; unavailable: string }>;

export function chatExportStem(title: string): string {
  const clean = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, "-");
  const stem = Array.from(clean).slice(0, 64).join("").replace(/^-|-$/g, "") || "vvvion-chat";
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem) ? `vvvion-${stem}` : stem;
}

function markdownHeading(title: string) {
  // Treat titles as literal text; they need not be valid Markdown.
  return title.replace(/\s+/gu, " ").trim().replace(/[\\`*_{}[\]()<>#|~]/g, "\\$&");
}

export function chatMarkdown(chat: Pick<Chat, "title" | "messages">, lang: Lang) {
  const words = labels[lang];
  const title = chat.title.trim() || words.emptyTitle;
  const doc = [`# ${markdownHeading(title)}\n\n`];
  for (const message of chat.messages) {
    if (!message.content || (message.role !== "user" && message.role !== "assistant")) continue;
    let content = message.content;
    if (message.role === "assistant") {
      const parsed = peelModelReaction(content, true).text;
      // Do not trim original hard Markdown line breaks or fenced source.
      if (parsed !== content.trimEnd()) content = parsed;
      content = exportChatCards(content, words.unavailable);
    }
    if (!content.trim()) continue;
    doc.push(`## ${words[message.role]}\n\n`, content, "\n\n");
  }
  return { filename: `${chatExportStem(title)}.md`, content: doc.join("") };
}

/** Use the browser download; Android's blob bridge observes the same anchor.
 * Keep the URL alive long enough for WebView/Safari to read it asynchronously. */
export function downloadChatFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.type = type;
  anchor.rel = "noopener";
  document.body.append(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
