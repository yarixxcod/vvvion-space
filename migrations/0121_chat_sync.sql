-- Deletions are remembered: a device that still holds a copy of a deleted conversation must not bring it back.
create table if not exists saved_chat_gone (
  user_id text not null references "user" (id) on delete cascade,
  id text not null,
  at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists saved_chat_gone_at_idx on saved_chat_gone (user_id, at desc);
-- The same for single messages: their ids, the latest 400.
alter table saved_chats add column if not exists gone jsonb not null default '[]'::jsonb;

-- What a person does with a chat in the own list. Hidden: until the next message.
alter table room_members add column if not exists pinned_at timestamptz;
alter table room_members add column if not exists muted boolean not null default false;
alter table room_members add column if not exists hidden_at timestamptz;
alter table room_members add column if not exists unread_mark boolean not null default false;
alter table saved_chats add column if not exists pinned_at timestamptz;

-- Quiet hours were on for everyone from 23 to 8 Moscow time without anyone choosing them, and what came then was lost.
-- They are off until a person turns them on, and they go by the clock of that person.
alter table push_settings alter column quiet_from set default 0;
alter table push_settings alter column quiet_to set default 0;
update push_settings set quiet_from = 0, quiet_to = 0 where quiet_from = 23 and quiet_to = 8;
alter table push_settings add column if not exists time_zone text not null default 'Europe/Moscow';
