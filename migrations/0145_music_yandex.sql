-- A personal Yandex Music account of an administrator. It serves only the person who connected it.
create table if not exists music_yandex (
  user_id text primary key references "user" (id) on delete cascade,
  token text not null default '',
  renew text not null default '',
  login text not null default '',
  plus boolean not null default false,
  shown boolean not null default true,
  trouble text not null default '',
  waiting text not null default '',
  waiting_until timestamptz,
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);
