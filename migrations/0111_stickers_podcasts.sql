-- Sticker packs that people make themselves. A picture is public by its unguessable id, like any sticker sent into a chat.
create table if not exists sticker_packs (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sticker_packs_user_idx on sticker_packs (user_id, updated_at desc);
create table if not exists sticker_items (
  id text primary key,
  pack_id text not null references sticker_packs (id) on delete cascade,
  mime text not null,
  size int not null,
  data text not null,
  created_at timestamptz not null default now()
);
create index if not exists sticker_items_pack_idx on sticker_items (pack_id, created_at, id);
create table if not exists sticker_installs (
  user_id text not null references "user" (id) on delete cascade,
  pack_id text not null references sticker_packs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, pack_id)
);
create index if not exists sticker_installs_pack_idx on sticker_installs (pack_id);

-- Podcasts: one record per feed for everyone, the subscriptions are personal.
create table if not exists podcasts (
  id text primary key,
  feed_url text not null unique,
  title text not null,
  author text not null default '',
  image text not null default '',
  about text not null default '',
  fetched_at timestamptz not null default now()
);
create table if not exists podcast_episodes (
  id text primary key,
  podcast_id text not null references podcasts (id) on delete cascade,
  title text not null,
  audio_url text not null,
  seconds int not null default 0,
  notes text not null default '',
  digest text not null default '',
  published_at timestamptz not null default now()
);
create index if not exists podcast_episodes_feed_idx on podcast_episodes (podcast_id, published_at desc);
create table if not exists podcast_subs (
  user_id text not null references "user" (id) on delete cascade,
  podcast_id text not null references podcasts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, podcast_id)
);
create index if not exists podcast_subs_feed_idx on podcast_subs (podcast_id);
