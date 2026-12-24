-- Long jobs of the AI agent. The working history is saved after every round, so a restart of the site
-- continues the job instead of losing it. lease_until says which copy of the site is working on a row.
create table if not exists agent_tasks (
  id uuid primary key,
  user_id text not null references "user" ("id") on delete cascade,
  chat_id text not null,
  message_id text not null,
  model text not null,
  lang text not null default 'ru' check (lang in ('ru', 'en', 'kk')),
  title text not null default '',
  goal text not null,
  options jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'waiting', 'done', 'failed', 'stopped')),
  progress jsonb not null default '{}'::jsonb,
  state jsonb,
  result text not null default '',
  error text not null default '',
  partial boolean not null default false,
  attempt_id text,
  tries integer not null default 0,
  rev integer not null default 0,
  worker text,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists agent_tasks_user_idx on agent_tasks (user_id, created_at desc);
create index if not exists agent_tasks_open_idx on agent_tasks (created_at) where status in ('queued', 'running');
