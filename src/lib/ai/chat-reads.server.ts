import type { Sql } from "../db.ts";
import type { Page } from "../mobile/http.ts";

const owner = "c.user_id = $1";

export function querySavedChats(sql: Sql, userId: string, limit: number) {
  return sql.query<{
    id: string;
    title: string;
    messages: unknown;
    unread: boolean | null;
    created_ms: number | string;
    updated_ms: number | string;
  }>(`
    select id, title, messages, unread,
           (extract(epoch from created_at) * 1000) as created_ms,
           (extract(epoch from updated_at) * 1000) as updated_ms
    from saved_chats c where ${owner}
    order by updated_at desc limit $2
  `, [userId, limit]);
}

export function queryConversationPage(sql: Sql, userId: string, page: Page, search: string) {
  return sql.query<{
    id: string;
    title: string;
    at: string;
    model: string | null;
    preview: string;
    pinned: boolean;
  }>(`
    with selected as (
      select c.*, case jsonb_typeof(c.messages)
        when 'array' then c.messages
        when 'string' then (c.messages #>> '{}')::jsonb
        else '[]'::jsonb
      end as entries
      from saved_chats c
      where ${owner}
        and ($2::timestamptz is null or (c.updated_at, c.id) < ($2::timestamptz, $3::text))
    )
    select c.id, c.title, c.updated_at::text as at, latest.model,
           coalesce(latest.preview, '') as preview, c.pinned
    from selected c
    left join lateral (
      select
        (array_agg(left(e->>'model', 160) order by i desc)
          filter (where e->>'role' = 'assistant' and nullif(e->>'model', '') is not null))[1] as model,
        (array_agg(left(regexp_replace(left(e->>'content', 1200), '[[:space:]]+', ' ', 'g'), 180)
          order by i desc) filter (where nullif(e->>'content', '') is not null))[1] as preview,
        bool_or(strpos(lower(e->>'content'), lower($4)) > 0) as matches
      from jsonb_array_elements(c.entries) with ordinality as item(e, i)
      where e->>'role' in ('assistant', 'user')
    ) latest on true
    where $4 = '' or strpos(lower(c.title), lower($4)) > 0 or latest.matches
    order by c.updated_at desc, c.id desc limit $5
  `, [userId, page.cursor?.at ?? null, page.cursor?.id ?? null, search, page.limit + 1]);
}
