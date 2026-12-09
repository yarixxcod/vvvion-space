-- Only transient ticket metadata; drafts and attachments are not copied here.
create table if not exists feed_moderation_tickets (
  position bigint generated always as identity primary key,
  ticket uuid not null unique,
  actor_id text not null unique,
  expires_at timestamptz not null
);
create table if not exists feed_moderation_dispatch (
  id integer primary key check (id = 1),
  holder uuid,
  lease_until timestamptz not null default '-infinity',
  next_at timestamptz not null default '-infinity'
);
insert into feed_moderation_dispatch(id) values (1) on conflict (id) do nothing;
