import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { assertActive, assertAdmin } from "./access";

export const AGENT_ROOM_ID = "vvvion-agent-notices";
export type AgentMessage = { id: string; title: string; body: string; at: string };

export const readAgentProfile = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertActive(context.userId);
    const { agentAccount } = await import("./circle-agent.server");
    return agentAccount();
  });

export const agentChatOf = createServerOnlyFn(async (userId: string) => {
  await assertActive(userId);
  const { agentAccount } = await import("./circle-agent.server");
  const sql = await getSql();
  const [agent, messages] = await Promise.all([
    agentAccount(sql),
    sql<AgentMessage>`
      select id, title, body, created_at::text as at from circle_agent_messages
      where recipient_id = ${userId} or recipient_id is null
      order by created_at desc, id desc limit 150
    `,
  ]);
  return { agent, messages: messages.reverse() };
});

export const readAgentChat = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("cache-control", "private, no-store");
    return agentChatOf(context.userId);
  });

export const readAgentAdmin = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { agentAccount } = await import("./circle-agent.server");
    const sql = await getSql();
    const [agent, candidates] = await Promise.all([
      agentAccount(sql),
      sql<{ id: string; email: string }>`select id, email from "user" where lower(trim(name)) = 'vvvion agent' order by email`,
    ]);
    return { agent, candidates };
  });

export const bindAgentAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (typeof input !== "string" || !input || input.length > 160) throw new Error("Выберите аккаунт VVVion Agent.");
    return input;
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql`
      insert into circle_agent (singleton, user_id)
      select true, id from "user" where id = ${data} and lower(trim(name)) = 'vvvion agent'
      on conflict (singleton) do nothing returning user_id
    `;
    if (!rows.length) throw new Error("Аккаунт не найден или уже подключён.");
  });

export const publishAgentAnnouncement = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const data = input as { title?: unknown; body?: unknown } | null;
    const title = typeof data?.title === "string" ? data.title.trim() : "";
    const body = typeof data?.body === "string" ? data.body.trim() : "";
    if (!title || !body || title.length > 160 || body.length > 4000) throw new Error("Введите заголовок и текст.");
    return { title, body };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql`
      insert into circle_agent_messages (id, title, body)
      select ${crypto.randomUUID()}, ${data.title}, ${data.body} from circle_agent
      returning id
    `;
    if (!rows.length) throw new Error("Сначала подключите аккаунт VVVion Agent.");
  });
