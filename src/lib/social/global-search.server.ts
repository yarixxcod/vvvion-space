import type { Sql } from "@/lib/db";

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
  return sql<CircleSearchHit>`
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
          select id, left(body, 4096) as body, created_at
          from room_messages
          where room_id = r.id
          order by created_at desc, id desc
          limit 100
        ) m
        where strpos(lower(m.body), lower(${query})) > 0
          and not exists (select 1 from circle_hidden_messages h where h.user_id = ${userId} and h.message_id = m.id)
        order by m.created_at desc, m.id desc
        limit 1
      ) hit on true
    )
    select id as "roomId", left(title, 140) as title, snippet
    from candidates
    where snippet is not null or strpos(lower(title), lower(${query})) > 0
    order by (strpos(lower(coalesce(title, '')), lower(${query})) > 0) desc, updated_at desc, id desc
    limit 8
  `;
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
  return sql<RoomSearchHit>`
    with visible as materialized (
      select m.id, m.created_at, left(m.body, 4096) as body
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
      select id, created_at, body, strpos(lower(body), lower(${query})) as pos from visible
    )
    select id as "messageId", created_at::text as at,
      substring(body from greatest(1, pos - 40) for 180) as snippet
    from hits where pos > 0
    order by created_at desc, id desc limit 20
  `;
}
