-- One player for one person: the queue and the second it stands at follow from the site to the app and back.
create table if not exists music_now (
  user_id text primary key references "user" ("id") on delete cascade,
  device text not null,
  name text not null default '',
  playing boolean not null default false,
  wave boolean not null default false,
  at_index integer not null default 0,
  at_ms bigint not null default 0,
  length_ms bigint not null default 0,
  mark text not null default '',
  items jsonb not null default '[]'::jsonb,
  changed_at timestamptz not null default now()
);

-- What was heard: for "listened recently" and for the endless wave.
create table if not exists music_plays (
  user_id text not null references "user" ("id") on delete cascade,
  src text not null,
  file text not null,
  title text not null default '',
  artist text not null default '',
  times integer not null default 1,
  last_at timestamptz not null default now(),
  primary key (user_id, src)
);
create index if not exists music_plays_recent on music_plays (user_id, last_at desc);

-- The song whose cover the whole playlist wears. Empty: the cover of its first song.
alter table music_lists add column if not exists cover text not null default '';
