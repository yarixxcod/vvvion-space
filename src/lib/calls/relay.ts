import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { assertAdmin } from "@/lib/social/access";
import { asRelay, type IceServer } from "./core";

export type RelayState = { kind: "cloudflare" | "turn" | null; address: string; at: string | null };

async function read(): Promise<RelayState> {
  const sql = await getSql();
  const [row] = await sql<{ kind: "cloudflare" | "turn"; address: string; at: string }>`select kind, address, updated_at::text as at from call_relay where id = 1`;
  return row ?? { kind: null, address: "", at: null };
}
export const getCallRelay = createServerFn({ method: "GET" }).middleware([authMiddleware]).handler(async ({ context }) => { await assertAdmin(context.userId); return read(); });

export const saveCallRelay = createServerFn({ method: "POST" }).middleware([authMiddleware]).validator((input: unknown) => asRelay(input))
  .handler(async ({ context, data }): Promise<RelayState> => {
    await assertAdmin(context.userId);
    const { relayServers } = await import("./calls.server");
    // A wrong key is better noticed here than during a call.
    await relayServers(data, context.userId);
    const { sealBotToken } = await import("@/lib/social/telegram-secret.server");
    const secret = sealBotToken(data.secret);
    const sql = await getSql();
    await sql`insert into call_relay (id, kind, address, secret, updated_at) values (1, ${data.kind}, ${data.address}, ${secret}, now())
      on conflict (id) do update set kind = excluded.kind, address = excluded.address, secret = excluded.secret, updated_at = now()`;
    (await import("./calls.server")).forgetRelay();
    return read();
  });
export const dropCallRelay = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }): Promise<RelayState> => {
  await assertAdmin(context.userId);
  const sql = await getSql();
  await sql`delete from call_relay where id = 1`;
  (await import("./calls.server")).forgetRelay();
  return read();
});
/** The same servers a call gets, for the check in the admin panel. */
export const tryCallRelay = createServerFn({ method: "POST" }).middleware([authMiddleware]).handler(async ({ context }): Promise<{ ice: IceServer[] }> => {
  await assertAdmin(context.userId);
  const { iceServers } = await import("./calls.server");
  return { ice: await iceServers(context.userId) };
});
