import { onlineLink } from "./online-core";

/** An error whose words may be shown. */
export class Plain extends Error {}
/** A file may lie on a neighbour server. Every step is checked: the way never leaves the servers of the service. */
export async function openFile(from: URL, init: RequestInit): Promise<Response> {
  let link = from;
  for (let step = 0; step < 4; step += 1) {
    const answer = await fetch(link, { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(answer.status)) return answer;
    await answer.body?.cancel();
    const next = onlineLink(new URL(answer.headers.get("location") ?? "", link).href.replace(/^http:/, "https:"));
    if (!next) throw new Plain("Сервис отправил на незнакомый адрес");
    link = next;
  }
  throw new Plain("Сервис водит по кругу");
}

/** What kind of a failure it was: a class, a status, a code of the network. Never an address: links of files are signed. */
export function codeOf(error: unknown): string {
  const row = error as { status?: unknown; code?: unknown; cause?: { code?: unknown } } | null;
  const word = (value: unknown) => (typeof value === "number" || (typeof value === "string" && /^[\w.-]{1,40}$/.test(value)) ? String(value) : "");
  return [error instanceof Error ? error.constructor.name : typeof error, word(row?.status), word(row?.code) || word(row?.cause?.code)].filter(Boolean).join(" ");
}
