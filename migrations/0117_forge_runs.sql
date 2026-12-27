-- Work of Forge that goes on by itself: the page may be closed, a restart of the site continues from the last finished step.
create table if not exists forge_runs (
  id uuid primary key,
  user_id text not null references "user" ("id") on delete cascade,
  -- The project is a file on the Disk of this person (disk_files.id).
  project_id text not null,
  model text not null,
  lang text not null default 'ru' check (lang in ('ru', 'en', 'kk')),
  way text not null default 'now' check (way in ('now', 'review', 'auto')),
  task text not null,
  active text not null default '',
  -- What the next step must do; the first step does the task itself.
  pending text not null default '',
  step integer not null default 0,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'stopped')),
  writing jsonb not null default '[]'::jsonb,
  proposal jsonb,
  summary text not null default '',
  error text not null default '',
  tries integer not null default 0,
  rev integer not null default 0,
  worker text,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists forge_runs_user_idx on forge_runs (user_id, created_at desc);
create index if not exists forge_runs_open_idx on forge_runs (created_at) where status in ('queued', 'running');
-- One work at a time in one project.
create unique index if not exists forge_runs_project_idx on forge_runs (project_id) where status in ('queued', 'running');
