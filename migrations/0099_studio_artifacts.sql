-- Studio: video models are configured by an administrator; the key never leaves the server.
-- An empty table keeps generation closed.
create table if not exists video_models (
  name text primary key,
  display_name text not null default '',
  base_url text not null default '',
  api_key text not null default '',
  protocol text not null default 'xai' check (protocol in ('xai', 'openai')),
  premium_only boolean not null default true,
  daily_limit integer not null default 3 check (daily_limit between 1 and 100),
  created_at timestamptz not null default now()
);

create table if not exists video_jobs (
  id text primary key,
  user_id text not null references "user"(id) on delete cascade,
  model text not null,
  prompt text not null,
  seconds integer not null,
  aspect text not null,
  resolution text not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  remote_id text not null default '',
  video_url text not null default '',
  stored boolean not null default false,
  error text not null default '',
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists video_jobs_user_idx on video_jobs (user_id, created_at desc);

-- No foreign key: the registry must outlive a deleted job or account until its object is removed.
create table if not exists video_objects (
  id text primary key,
  retry_at timestamptz not null default now()
);

-- Artifacts a person chose to keep. They survive deletion of the source chat.
create table if not exists saved_artifacts (
  id text primary key,
  user_id text not null references "user"(id) on delete cascade,
  source_key text not null,
  title text not null,
  kind text not null check (kind in ('html', 'svg', 'document', 'code')),
  lang text not null default '',
  chat_id text not null default '',
  versions text not null,
  updated_at timestamptz not null default now(),
  unique (user_id, source_key)
);
create index if not exists saved_artifacts_user_idx on saved_artifacts (user_id, updated_at desc);
