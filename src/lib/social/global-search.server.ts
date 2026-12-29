import type { Sql } from "@/lib/db";
import { openRows } from "../seal/seal.server.ts";

export type CircleSearchHit = {
  roomId: string;
  title: string | null;
  snippet: string | null;
};

export function validGlobalQuery(input: unknown): string {
  if (typeof input !== "string" || input.length > 120) throw new Error("Invalid search query");
  return input.trim();
}

/** Same room membership as Messenger; hidden messages and blocked DMs are omitted. */
export async function searchCircle(sql: Sql, userId: string, raw: string): Promise<CircleSearchHit[]> {
  const query = validGlobalQuery(raw);
  if (query.length < 2) return [];
  // Open messages are searched by the database. Sealed ones are read here: a hundred newest of every chat, as before.
  const rows = await sql<CircleSearchHit & { named: boolean }>`
    with recent_rooms as materialized (
      select r.id, r.kind, r.title, r.updated_at
      from room_members me join rooms r on r.id = me.room_id
      where me.user_id = ${userId}
        and (
          r.kind <> 'dm' or not exists (
            select 1 from room_members peer
            where peer.room_id = r.id and peer.user_id <> me.user_id
              and (circle_has_block(me.user_id, peer.user_id)
                or exists (select 1 from circle_agent agent where agent.user_id = peer.user_id))
          )
        )
      order by r.updated_at desc, r.id desc
      limit 80
    ), candidates as (
      select r.id, r.updated_at,
        case when r.kind = 'group' then r.title else (
          select u.name from room_members peer join "user" u on u.id = peer.user_id
          where peer.room_id = r.id and peer.user_id <> ${userId}
          order by peer.user_id limit 1
        ) end as title,
        hit.snippet
      from recent_rooms r
      left join lateral (
        select substring(m.body from greatest(1, strpos(lower(m.body), lower(${query})) - 32) for 140) as snippet
        from (
          select id, left(body, 4096) as body, refs, created_at
          from room_messages
          where room_id = r.id
          order by created_at desc, id desc
          limit 100
        ) m
        where m.refs is null and strpos(lower(m.body), lower(${query})) > 0
          and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = m.id)
        order by m.created_at desc, m.id desc
        limit 1
      ) hit on true
    )
    select id as "roomId", left(title, 140) as title, snippet, strpos(lower(coalesce(title, '')), lower(${query})) > 0 as named
    from candidates
    order by named desc, updated_at desc, id desc
  `;
  const silent = rows.filter((row) => row.snippet === null).map((row) => row.roomId);
  const sealed = silent.length ? await sql<{ id: string; room: string; body: string }>`
    select m.id, m.room_id as room, m.body from unnest(${silent}::text[]) as wanted(id)
    cross join lateral (select id, room_id, body, refs, created_at from room_messages where room_id = wanted.id order by created_at desc, id desc limit 100) m
    where m.refs is not null and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = m.id)
    order by m.created_at desc, m.id desc limit 4000
  ` : [];
  await openRows(sealed, [{ key: "body", id: (row) => row.id }], sql);
  const said = new Map<string, string>();
  for (const row of sealed) { const words = said.has(row.room) ? null : around(row.body, query, 32, 140); if (words) said.set(row.room, words); }
  return rows.map(({ named, ...row }) => ({ ...row, named, snippet: row.snippet ?? said.get(row.roomId) ?? null }))
    .filter((row) => row.named || row.snippet !== null).slice(0, 8).map(({ roomId, title, snippet }) => ({ roomId, title, snippet }));
}

/** A piece of the text around the words, or null when they are not there. */
function around(body: string, query: string, before: number, size: number): string | null {
  const at = body.toLocaleLowerCase("ru").indexOf(query.toLocaleLowerCase("ru"));
  return at < 0 ? null : body.slice(Math.max(0, at - before + 1), Math.max(0, at - before + 1) + size);
}

export type RoomSearchHit = {
  messageId: string;
  at: string;
  snippet: string;
};

export function roomSearchInput(input: unknown): { roomId: string; query: string } {
  if (!input || typeof input !== "object") throw new Error("Invalid room search");
  const { roomId, query } = input as Record<string, unknown>;
  if (typeof roomId !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(roomId)) throw new Error("Invalid room search");
  return { roomId, query: validGlobalQuery(query) };
}

/** Limit each request to one authorized room and its newest 1000 visible messages. */
export async function searchRoomHistory(sql: Sql, userId: string, input: unknown): Promise<RoomSearchHit[]> {
  const { roomId, query } = roomSearchInput(input);
  if (query.length < 2) return [];
  const rows = await sql<RoomSearchHit & { sealed: boolean }>`
    with visible as materialized (
      select m.id, m.created_at, m.refs, case when m.refs is null then left(m.body, 4096) else m.body end as body
      from room_members me
      join rooms r on r.id = me.room_id
      join room_messages m on m.room_id = r.id
      where me.user_id = ${userId} and r.id = ${roomId}
        and not exists (select 1 from circle_hidden_messages h where h.user_id = me.user_id and h.message_id = m.id)
        and (r.kind <> 'dm' or not exists (
          select 1 from room_members peer where peer.room_id = r.id and peer.user_id <> me.user_id
            and (circle_has_block(me.user_id, peer.user_id)
              or exists (select 1 from circle_agent agent where agent.user_id = peer.user_id))
        ))
      order by m.created_at desc, m.id desc
      limit 1000
    ), hits as (
      select id, created_at, refs, body, strpos(lower(body), lower(${query})) as pos from visible
    )
    select id as "messageId", created_at::text as at,
      case when refs is null then substring(body from greatest(1, pos - 40) for 180) else body end as snippet, refs is not null as sealed
    from hits where refs is not null or pos > 0
    order by created_at desc, id desc
  `;
  await openRows(rows, [{ key: "snippet", id: (row) => row.messageId }], sql);
  return rows.flatMap(({ sealed, ...row }) => { const snippet = sealed ? around(row.snippet, query, 41, 180) : row.snippet; return snippet === null ? [] : [{ ...row, snippet }]; }).slice(0, 20);
}
