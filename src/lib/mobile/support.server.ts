import { labelOf, TICKET_CATEGORIES } from "@/lib/social/support-core";
import { mobileError } from "./http.server";

const said = async <T>(work: () => Promise<T>): Promise<T> => {
  try { return await work(); } catch (error) {
    if (error instanceof Error && /^[А-ЯЁ]/.test(error.message) && error.message.length < 180) return mobileError(/не найден/i.test(error.message) ? 404 : 400, error.message);
    throw error;
  }
};
const stamp = (value: string) => Date.parse(value.includes("T") ? value : value.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")) || 0;

/** The agent of the service: what it wrote, and the requests to the support. */
export function supportFor(userId: string, query: URLSearchParams) {
  return said<unknown>(async () => {
    const id = query.get("id");
    const support = await import("@/lib/social/support");
    if (id) {
      const { ticket, messages, files } = await support.ticketOf(userId, support.idOf(id, "Обращение не найдено"));
      if (ticket.user_id !== userId) return mobileError(404, "Обращение не найдено");
      return {
        ticket: { id: ticket.id, subject: ticket.subject, status: ticket.status, category: labelOf(TICKET_CATEGORIES, ticket.category), at: stamp(ticket.updated_at) },
        messages: messages.filter((row) => !row.internal).map((row) => ({ id: row.id, mine: row.author_id === userId, text: row.body, at: stamp(row.created_at), pictures: files.filter((file) => file.message_id === row.id).map((file) => `data:${file.mime};base64,${file.data}`) })),
      };
    }
    const { agentChatOf } = await import("@/lib/social/circle-agent");
    const [{ agent, messages }, tickets] = await Promise.all([agentChatOf(userId), support.ticketsOf(userId)]);
    return {
      agent: agent ? { name: "VVVion Agent", image: agent.image } : null,
      news: messages.map((row) => ({ id: row.id, title: row.title, text: row.body, at: stamp(row.at) })),
      tickets: tickets.map((row) => ({ id: row.id, subject: row.subject, status: row.status, category: labelOf(TICKET_CATEGORIES, row.category), at: stamp(row.updated_at) })),
      categories: TICKET_CATEGORIES.map(([key, name]) => ({ id: key, name })),
    };
  });
}

export function supportAct(userId: string, body: Record<string, unknown>) {
  return said<unknown>(async () => {
    const support = await import("@/lib/social/support");
    switch (body.action) {
      case "open": return support.openTicketOf(userId, support.ticketInput(body));
      case "reply": return support.replyTicketOf(userId, support.replyInput(body));
      case "state": return support.setTicketOf(userId, support.stateInput(body));
      default: return mobileError(400, "Действие не найдено");
    }
  });
}
