import { getSql } from "@/lib/db";
import { assertActive } from "./access";
import { getSessionUser } from "@/lib/auth/verify.server";

const POLL_MS = 2500;
const LEASE_MS = 55_000;
const HEARTBEAT_MS = 12_000;
const MAX_STREAMS = 96;
const MAX_PER_USER = 4;

type Subscriber = {
  room: string;
  user: string;
  stamp?: string;
  send: (event: "ready" | "invalidate" | "heartbeat") => void;
  close: () => void;
};

const subscribers = new Set<Subscriber>();
let timer: ReturnType<typeof setTimeout> | undefined;
let sampling = false;

function schedule() {
  if (!timer && !sampling && subscribers.size) {
    timer = setTimeout(() => {
      timer = undefined;
      void sample();
    }, POLL_MS);
  }
}

async function sample() {
  sampling = true;
  const current = [...subscribers];
  try {
    const sql = await getSql();
    // One indexed query across active rooms, not one query per browser.
    // Only the current page contributes; personal hides are local actions.
    const rows = await sql<{ id: string; members: string[]; stamp: string }>`
      select r.id, peers.members, concat_ws('|', r.updated_at::text, r.reaction_version::text, peers.stamp, recent.stamp) as stamp
      from rooms r
      cross join lateral (
        select array_agg(rm.user_id order by rm.user_id)
                 filter (where account.banned_at is null and limits.user_id is null) as members,
               md5(json_agg(json_build_array(rm.user_id, rm.last_read_at) order by rm.user_id)::text) as stamp
        from room_members rm
        left join members account on account.user_id = rm.user_id
        left join account_limits limits on limits.user_id = rm.user_id and limits.suspended_until > now()
        where rm.room_id = r.id
      ) peers
      cross join lateral (
        select md5(json_agg(json_build_array(m.id, m.edited_at, u.name, u.image, likes.stamp)
                     order by m.created_at desc, m.id desc)::text) as stamp
        from (
          select id, user_id, created_at, edited_at from room_messages
          where room_id = r.id order by created_at desc, id desc limit 120
        ) m
        left join "user" u on u.id = m.user_id
        cross join lateral (
          select md5(json_agg(json_build_array(l.user_id, l.created_at) order by l.user_id)::text) as stamp
          from room_message_likes l where l.message_id = m.id
        ) likes
      ) recent
      where r.id = any(${[...new Set(current.map(s => s.room))]}::text[]) and r.kind in ('dm', 'group')
    `;
    const byRoom = new Map(rows.map(row => [row.id, row]));
    for (const sub of current) {
      if (!subscribers.has(sub)) continue;
      const row = byRoom.get(sub.room);
      if (!row?.members?.includes(sub.user)) {
        sub.close();
        continue;
      }
      if (sub.stamp !== row.stamp) {
        const event = sub.stamp === undefined ? "ready" : "invalidate";
        sub.stamp = row.stamp;
        sub.send(event);
      }
    }
  } catch {
    // Fall back to the original authorized request path if the DB is degraded.
    for (const sub of current) sub.close();
  } finally {
    sampling = false;
    schedule();
  }
}

const noCache = { "Cache-Control": "private, no-store, no-transform" };

/** `known`: the person the mobile API has already checked. */
export async function handleCircleStream(request: Request, known?: string): Promise<Response> {
  const empty = (status: number) => new Response(null, { status, headers: noCache });
  const url = new URL(request.url);
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (!known && ((site && site !== "same-origin") || (origin && origin !== url.origin))) return empty(403);
  if (!request.headers.get("accept")?.includes("text/event-stream")) return empty(406);
  if (process.env.VVVION_DISABLE_CIRCLE_STREAM === "1" ||
      subscribers.size >= MAX_STREAMS) return empty(503);
  const room = url.searchParams.get("room") ?? "";
  if (!room || room.length > 128 || /[\s"'<>]/.test(room)) return empty(404);
  try {
    const user = known ? { id: known } : await getSessionUser();
    if (!user) return empty(401);
    try { await assertActive(user.id); } catch { return empty(403); }
    const sql = await getSql();
    const member = await sql`select 1 from room_members m join rooms r on r.id = m.room_id
      where m.room_id = ${room} and m.user_id = ${user.id} and r.kind in ('dm', 'group') limit 1`;
    if (!member.length) return empty(404);
    if (request.signal.aborted || subscribers.size >= MAX_STREAMS ||
        [...subscribers].filter(s => s.user === user.id).length >= MAX_PER_USER) return empty(503);

    let cancel = () => {};
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          subscribers.delete(sub);
          if (!subscribers.size && timer) { clearTimeout(timer); timer = undefined; }
          clearTimeout(lease);
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", close);
          try { controller.close(); } catch { /* canceled or closed */ }
        };
        const send: Subscriber["send"] = (event) => {
          if (closed) return;
          if ((controller.desiredSize ?? 0) <= 0) { close(); return; }
          // No message, room ID, member ID or database stamp is ever sent.
          controller.enqueue(encoder.encode(event === "heartbeat" ? ": heartbeat\n\n" : `event: ${event}\ndata: {}\n\n`));
        };
        const sub: Subscriber = { room, user: user.id, close, send };
        const lease = setTimeout(close, LEASE_MS);
        const heartbeat = setInterval(() => send("heartbeat"), HEARTBEAT_MS);
        cancel = close;
        subscribers.add(sub);
        request.signal.addEventListener("abort", close, { once: true });
        if (request.signal.aborted) { close(); return; }
        controller.enqueue(encoder.encode("retry: 7000\n: open\n\n"));
        schedule();
      },
      cancel() { cancel(); },
    }, { highWaterMark: 4 });
    return new Response(stream, {
      headers: { ...noCache, "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" },
    });
  } catch {
    return empty(503);
  }
}
