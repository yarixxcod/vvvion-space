-- Automatic care for chat providers. The hourly counters already exist; this
-- only stores the decision, the admin's limits and a restorable copy.
alter table catalog_providers add column if not exists health_since timestamptz not null default now();
alter table catalog_providers add column if not exists paused_at timestamptz;

create table if not exists provider_care (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  pause_hours smallint not null default 6 check (pause_hours between 1 and 168),
  remove_days smallint not null default 7 check (remove_days between 1 and 90),
  checked_at timestamptz not null default 'epoch'
);
insert into provider_care (id) values (true) on conflict (id) do nothing;

create table if not exists removed_providers (
  provider_id text primary key,
  model_name text not null references catalog_models (name) on update cascade on delete cascade,
  base_url text not null,
  api_key text not null default '',
  model_id text not null default '',
  reason text not null default '',
  removed_at timestamptz not null default now()
);
create index if not exists removed_providers_recent on removed_providers (removed_at desc);
