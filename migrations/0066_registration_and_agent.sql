create table if not exists legal_versions (
  id text primary key,
  privacy_html text not null,
  terms_html text not null,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists legal_draft_idx on legal_versions ((published_at is null)) where published_at is null;

alter table "user" add column if not exists legal_version_id text references legal_versions (id);
alter table "user" add column if not exists legal_accepted_at timestamptz;

create table if not exists circle_agent (
  singleton boolean primary key default true check (singleton),
  user_id text not null references "user" (id) on delete restrict
);

create table if not exists circle_agent_messages (
  id text primary key,
  recipient_id text references "user" (id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists circle_agent_messages_recipient_idx
  on circle_agent_messages (recipient_id, created_at desc, id desc);

create or replace function protect_circle_agent_dm() returns trigger language plpgsql as $$
begin
  if exists (
    select 1 from rooms r join room_members m on m.room_id = r.id
    join circle_agent a on a.user_id = m.user_id
    where r.kind = 'dm' and r.id = new.room_id
  ) then
    raise exception 'VVVion Agent is read-only';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_agent_message on room_messages;
create trigger protect_agent_message before insert on room_messages
  for each row execute function protect_circle_agent_dm();
drop trigger if exists protect_agent_file on room_files;
create trigger protect_agent_file before insert on room_files
  for each row execute function protect_circle_agent_dm();
