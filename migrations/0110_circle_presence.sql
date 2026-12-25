-- Who has the messenger open right now. Separate from user_presence, which also silences push notifications.
create table if not exists circle_presence (
  user_id text primary key references "user" (id) on delete cascade,
  seen_at timestamptz not null default now()
);
create index if not exists room_files_room_idx on room_files (room_id, created_at desc);
