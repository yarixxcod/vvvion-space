-- Playlists and liked tracks of a person. Entries only point to files, access is checked by the file routes as before.
create table if not exists music_lists (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" ("id") on delete cascade,
  kind text not null default 'list' check (kind in ('list', 'liked')),
  name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists music_lists_one_liked on music_lists (user_id) where kind = 'liked';
create index if not exists music_lists_user on music_lists (user_id, updated_at desc);

create table if not exists music_list_items (
  id bigint generated always as identity primary key,
  list_id uuid not null references music_lists (id) on delete cascade,
  src text not null,
  file text not null,
  title text not null default '',
  artist text not null default '',
  added_at timestamptz not null default now(),
  unique (list_id, src)
);
