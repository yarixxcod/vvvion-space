import { getSql } from "@/lib/db";

/** The way of a notification to the open app: straight over its own connection. What came while it was away waits for two days. */
type Listener = { user: string; send: (id: string, data: Record<string, string>) => void; close: () => void };
const listeners = new Set<Listener>();
const MAX = 400, MAX_PER_USER = 6;
const LEASE_MS = 9 * 60_000, HEARTBEAT_MS = 50_000, BACKLOG = 20;
let nextSweep = 0;

/** `keep`: false for what matters only at this second, such as a call that ended or a word to someone who is on the site already. */
export async function tellApp(userId: string, data: Record<string, string>, keep: boolean) {
  let id = "";
  if (keep) {
    const sql = await getSql();
    if (Date.now() > nextSweep) {
      nextSweep = Date.now() + 60 * 60_000;
      void sql`delete from app_notices where created_at < now() - interval '2 days'`.catch(() => undefined);
    }
    // Only people with the app have something to read it with.
    const [row] = await sql<{ id: string }>`insert into app_notices (user_id, data) select ${userId}, ${JSON.stringify(data)}::jsonb
      where exists (select 1 from app_devices where user_id = ${userId} and seen_at > now() - interval '30 days') returning id::text as id`;
    id = row?.id ?? "";
  }
  for (const item of listeners) if (item.user === userId) item.send(id, data);
}

const noCache = { "cache-control": "private, no-store, no-transform", "x-accel-buffering": "no" };

export async function noticeStream(request: Request, userId: string, firebase: boolean): Promise<Response> {
  if (listeners.size >= MAX || [...listeners].filter((item) => item.user === userId).length >= MAX_PER_USER) return new Response(null, { status: 503, headers: noCache });
  const asked = new URL(request.url).searchParams.get("after") ?? "";
  const sql = await getSql();
  await sql`insert into app_devices (user_id, seen_at) values (${userId}, now()) on conflict (user_id) do update set seen_at = now()`;
  // A new phone begins from now and does not ring about yesterday.
  const known = /^\d{1,18}$/.test(asked) ? asked : (await sql<{ id: string }>`select coalesce(max(id), 0)::text as id from app_notices where user_id = ${userId}`)[0]?.id ?? "0";
  const missed = asked ? await sql<{ id: string; data: Record<string, string> | string }>`
    select id::text as id, data from (select id, data from app_notices where user_id = ${userId} and id > ${known}::bigint and created_at > now() - interval '1 day' order by id desc limit ${BACKLOG}) last order by id` : [];
  const words = new TextEncoder();
  let cancel = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (text: string) => { if (!closed) try { controller.enqueue(words.encode(text)); } catch { item.close(); } };
      const item: Listener = {
        user: userId,
        send: (id, data) => write(`${id ? `id: ${id}\n` : ""}event: notice\ndata: ${JSON.stringify(data)}\n\n`),
        close: () => {
          if (closed) return;
          closed = true;
          listeners.delete(item);
          clearTimeout(lease);
          clearInterval(beat);
          request.signal.removeEventListener("abort", item.close);
          try { controller.close(); } catch { /* closed by the phone */ }
        },
      };
      const lease = setTimeout(item.close, LEASE_MS);
      const beat = setInterval(() => write(": beat\n\n"), HEARTBEAT_MS);
      cancel = item.close;
      listeners.add(item);
      request.signal.addEventListener("abort", item.close, { once: true });
      write(`id: ${missed.at(-1)?.id ?? known}\nevent: hello\ndata: ${JSON.stringify({ firebase })}\n\n`);
      for (const row of missed) item.send(row.id, typeof row.data === "string" ? (JSON.parse(row.data) as Record<string, string>) : row.data);
    },
    cancel: () => cancel(),
  });
  return new Response(stream, { headers: { ...noCache, "content-type": "text/event-stream; charset=utf-8" } });
}
