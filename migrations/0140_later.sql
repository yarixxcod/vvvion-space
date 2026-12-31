-- Messages and posts that go out at a chosen time, and the count of username changes.
create table if not exists scheduled_messages (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  room_id text not null references rooms (id) on delete cascade,
  body text not null default '',
  reply_to_id text,
  uploads text[] not null default '{}',
  due_at timestamptz not null,
  held_until timestamptz,
  tries integer not null default 0,
  problem text,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_messages_due_idx on scheduled_messages (due_at) where problem is null;
create index if not exists scheduled_messages_room_idx on scheduled_messages (user_id, room_id, due_at);
-- The post itself lies in `posts` with its files, hidden until its time.
create table if not exists scheduled_posts (
  post_id text primary key references posts (id) on delete cascade,
  user_id text not null references "user" (id) on delete cascade,
  due_at timestamptz not null
);
create index if not exists scheduled_posts_due_idx on scheduled_posts (due_at);
create table if not exists handle_changes (
  user_id text not null references "user" (id) on delete cascade,
  changed_at timestamptz not null default now()
);
create index if not exists handle_changes_user_idx on handle_changes (user_id, changed_at);
