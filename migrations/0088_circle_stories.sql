create table circle_stories (
  id uuid primary key,
  author_id text not null references "user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
  byte_size integer not null check (byte_size > 0 and byte_size <= 8388608),
  check (expires_at > created_at)
);
create index circle_stories_expiry_idx on circle_stories (expires_at, id);
create index circle_stories_recent_idx on circle_stories (created_at desc, id);
create index circle_stories_author_idx on circle_stories (author_id, expires_at);

create table circle_story_media (
  story_id uuid primary key references circle_stories(id) on delete cascade,
  data bytea not null check (octet_length(data) between 1 and 8388608)
);

create table circle_story_views (
  story_id uuid not null references circle_stories(id) on delete cascade,
  viewer_id text not null references "user"(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index circle_story_views_recent_idx on circle_story_views (story_id, viewed_at desc, viewer_id);
create index circle_story_views_viewer_idx on circle_story_views (viewer_id);

-- Publication is serialized for the store-wide storage cap. This one row
-- is only locked during a DB write, never while reading a network request.
create table circle_story_write_guard (
  id integer primary key check (id = 1)
);
insert into circle_story_write_guard (id) values (1);

create table circle_story_quota (
  user_id text primary key references "user"(id) on delete cascade,
  reset_at timestamptz not null,
  publications smallint not null check (publications between 1 and 12)
);
create index circle_story_quota_expiry_idx on circle_story_quota (reset_at);
