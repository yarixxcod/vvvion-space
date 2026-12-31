import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

export type ChatCard = { kind: "pay"; amount: number; note: string; from: string } | { kind: "person"; id: string; name: string; handle: string; image: string | null };
/** A transfer or a contact sent in a chat. The words come from the bank and the profile, never from the message. */
export const readChatCard = createServerFn({ method: "POST" }).middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = input && typeof input === "object" ? input as { kind?: unknown; id?: unknown } : {};
    if ((raw.kind !== "pay" && raw.kind !== "person") || typeof raw.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(raw.id)) throw new Error("Карточка не найдена");
    return { kind: raw.kind, id: raw.id } as { kind: "pay" | "person"; id: string };
  })
  .handler(async ({ context, data }): Promise<ChatCard | null> => {
    const { assertActive } = await import("@/lib/social/access");
    await assertActive(context.userId);
    const [{ cardsFor }, { getSql }] = await Promise.all([import("@/lib/mobile/circle.server"), import("@/lib/db")]);
    const card = (await cardsFor(await getSql(), { books: [], posts: [], mega: [], screen: [], [data.kind === "pay" ? "pay" : "people"]: [data.id] })).get(data.id);
    if (!card) return null;
    return card.kind === "pay" ? { kind: "pay", amount: Number(card.title), note: card.note, from: card.from ?? "" } : { kind: "person", id: card.id, name: card.title, handle: card.note, image: card.image ?? null };
  });
