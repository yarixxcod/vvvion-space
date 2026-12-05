-- Per-account Circle controls. Existing conversations and relationships are unchanged.
create table if not exists circle_blocks (
  blocker_id text not null references "user" (id) on delete cascade,
  blocked_id text not null references "user" (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create or replace function circle_has_block(first_id text, second_id text)
returns boolean language sql stable as $$
  select exists (
    select 1 from circle_blocks b
    where (b.blocker_id = first_id and b.blocked_id = second_id)
       or (b.blocker_id = second_id and b.blocked_id = first_id)
  );
$$;

alter table room_messages add column if not exists edited_at timestamptz;
alter table room_messages add column if not exists reply_to_id text references room_messages (id) on delete set null;
create index if not exists circle_reply_to_idx on room_messages (reply_to_id) where reply_to_id is not null;
create index if not exists circle_message_page_idx on room_messages (room_id, created_at desc, id desc);

create table if not exists circle_hidden_messages (
  user_id text not null references "user" (id) on delete cascade,
  message_id text not null references room_messages (id) on delete cascade,
  primary key (user_id, message_id)
);
create index if not exists circle_hidden_message_idx on circle_hidden_messages (message_id);

-- Durable queue: filesystem deletion never happens in a SQL transaction
-- that can still be rolled back. Covers room/message cascades and erasure.
create table if not exists circle_blob_gc (
  id text primary key,
  queued_at timestamptz not null default now(),
  check (id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
);
create index if not exists circle_room_blob_idx on room_files (blob_path) where blob_path is not null;
create index if not exists circle_file_upload_room_idx on file_uploads (room_id);
create index if not exists circle_blob_gc_order_idx on circle_blob_gc (queued_at, id);

create or replace function circle_enqueue_room_file_gc() returns trigger language plpgsql as $$
begin
  if old.blob_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    insert into circle_blob_gc (id) values (old.blob_path) on conflict do nothing;
  end if;
  return old;
end;
$$;

create or replace function circle_enqueue_room_upload_gc() returns trigger language plpgsql as $$
begin
  insert into circle_blob_gc (id)
    select u.id from file_uploads u
    where u.room_id = old.id and u.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    on conflict do nothing;
  return old;
end;
$$;

drop trigger if exists circle_room_file_gc on room_files;
create trigger circle_room_file_gc after delete on room_files
  for each row execute function circle_enqueue_room_file_gc();
drop trigger if exists circle_room_upload_gc on rooms;
create trigger circle_room_upload_gc after delete on rooms
  for each row execute function circle_enqueue_room_upload_gc();
