export const ASSISTANT_NAME_LIMIT = 32;

/** A single line of display text, not markup or a source of direction overrides. */
export function cleanAssistantName(value: string): string {
  const clean = value.normalize("NFC")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, " ")
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/gu, " ")
    .trim();
  return [...clean].slice(0, ASSISTANT_NAME_LIMIT).join("").trimEnd();
}

export function shownAssistantName(name: string | null, persona: string | undefined, fallback: string): string {
  return name || persona || fallback;
}

export function assertAssistantNameOwner(sessionId: string, expectedAccount: string) {
  // The client must never accidentally save an open form against a replacement login.
  if (sessionId !== expectedAccount || sessionId === "dev-user") throw new Error("Session changed");
}
