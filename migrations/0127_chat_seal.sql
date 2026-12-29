-- Encryption of messages and files at rest. The master key lives in the settings of the server and never here.
-- Every chat has a key of its own; this table keeps it only wrapped by the master key.
create table if not exists seal_keys (
  id text primary key,
  scope text not null,
  -- The fingerprint of the master key that wrapped this one. It opens nothing by itself.
  master text not null,
  wrapped text not null,
  made_at timestamptz not null default now(),
  unique (scope, master)
);
-- What a sealed message holds, in the words the database needs: 'link' for the tab of links, 'mega:<id>' for the right to open a shared file.
alter table room_messages add column if not exists refs text[];
create index if not exists room_messages_refs_idx on room_messages using gin (refs) where refs is not null;
-- The progress of sealing the old messages.
create table if not exists seal_work (
  id integer primary key default 1 check (id = 1),
  state text not null default 'off' check (state in ('off', 'running', 'done', 'failed')),
  sealed bigint not null default 0,
  note text not null default '',
  beat_at timestamptz,
  started_at timestamptz,
  done_at timestamptz
);
insert into seal_work (id) values (1) on conflict (id) do nothing;
do $$ begin
  if to_regclass('public.scheduled_jobs') is not null then insert into scheduled_jobs (name) values ('seal') on conflict (name) do nothing; end if;
end $$;
