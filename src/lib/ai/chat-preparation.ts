import type { Chat, ChatMessage } from "./types";

type Preparation =
  | { status: "ready" }
  | { status: "stopped" }
  | { status: "failed"; cause: unknown };

/** Wait for the account copy only briefly: on a poor connection the question goes
 * out while that copy keeps saving in its own queue. */
export function settleWithin(write: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => { clearTimeout(timer); resolve(); };
    void write.then(done, done);
  });
}

/** Stop marks the turn immediately; an in-flight persistence write still settles in its own queue. */
export function waitForChatPreparation(write: Promise<void>, signal: AbortSignal): Promise<Preparation> {
  return new Promise((resolve) => {
    const finish = (result: Preparation) => {
      signal.removeEventListener("abort", abort);
      resolve(result);
    };
    const abort = () => finish({ status: "stopped" });
    signal.addEventListener("abort", abort, { once: true });
    // Always observe rejection even when the stop has already won the race.
    void write.then(
      () => finish(signal.aborted ? { status: "stopped" } : { status: "ready" }),
      (cause: unknown) => finish(signal.aborted ? { status: "stopped" } : { status: "failed", cause }),
    );
    if (signal.aborted) abort();
  });
}

export function finishUnstartedReply(chat: Chat, replyId: string, outcome: "stopped" | { error: string }, now: number): Chat {
  return {
    ...chat,
    updatedAt: Math.max(now, chat.updatedAt + 1),
    messages: chat.messages.map((item) => item.id !== replyId || item.role !== "assistant" ? item : ({
      ...item,
      live: undefined,
      stopped: outcome === "stopped" || undefined,
      error: outcome === "stopped" ? undefined : outcome.error,
    })),
  };
}

/** Reuse the turn id, original settings and media when editing its text. */
export function editUserTurn(message: ChatMessage | undefined, text: string): ChatMessage | null {
  if (message?.role !== "user") return null;
  const content = text.trim();
  if (!content && !message.files?.length) return null;
  return { ...message, content, praised: undefined };
}
