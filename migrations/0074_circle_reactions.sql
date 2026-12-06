-- Keep existing heart reactions untouched so the previous web build can roll back.
create table if not exists circle_message_reactions (
  message_id text not null references room_messages(id) on delete cascade,
  user_id text not null references "user"(id) on delete cascade,
  reaction text not null check (reaction in ('thumbs', 'laugh', 'sparkles', 'wow')),
  primary key (message_id, user_id, reaction)
);
create index if not exists circle_reactions_user_idx on circle_message_reactions(user_id);

-- Invalidate open views without bumping conversation timestamps or unread status.
alter table rooms add column if not exists reaction_version bigint not null default 0;
