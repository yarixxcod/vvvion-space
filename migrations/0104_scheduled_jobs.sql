-- When each background job last ran. A row is claimed before the work, so a restart or a second copy of the site never repeats it.
create table if not exists scheduled_jobs (
  name text primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  failed boolean not null default false
);
-- Seeded as "just ran": the first daily run waits for its own hour, not for the deploy.
insert into scheduled_jobs (name) values ('calendar'), ('payments'), ('payments-full'), ('daily')
on conflict (name) do nothing;
