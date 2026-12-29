-- Traffic as the apps count it. Kept apart from the counters of the servers: the two are never added together.
create table if not exists vpn_app_counters (
  user_id text not null references "user" (id) on delete cascade,
  source text not null,
  upload_bytes bigint not null default 0,
  download_bytes bigint not null default 0,
  baseline_upload bigint not null default 0,
  baseline_download bigint not null default 0,
  reported_at timestamptz not null default now(),
  primary key (user_id, source)
);
create table if not exists vpn_app_days (
  user_id text not null references "user" (id) on delete cascade,
  day date not null,
  upload_bytes bigint not null default 0,
  download_bytes bigint not null default 0,
  primary key (user_id, day)
);

-- Video Studio: more gateways, what each model can do, and everything a clip was made with.
alter table video_models drop constraint if exists video_models_protocol_check;
alter table video_models add constraint video_models_protocol_check check (protocol in
  ('xai', 'openai', 'ark', 'dashscope', 'minimax', 'kling', 'runway', 'fal', 'replicate', 'higgsfield'));
alter table video_models add column if not exists image_model text not null default '';
alter table video_models add column if not exists caps jsonb not null default '{}'::jsonb;
alter table video_models add column if not exists enabled boolean not null default true;
alter table video_jobs add column if not exists mode text not null default 'create';
alter table video_jobs add column if not exists options jsonb not null default '{}'::jsonb;
alter table video_jobs add column if not exists source_id text;
alter table video_jobs add column if not exists poll_url text not null default '';
alter table video_jobs add column if not exists result_url text not null default '';
alter table video_jobs add column if not exists starred boolean not null default false;
alter table video_jobs add column if not exists origin text not null default 'site';
-- A scene of a storyboard waits for the one before it.
alter table video_jobs add column if not exists after_id text;
alter table video_jobs add column if not exists board text not null default '';
alter table video_jobs add column if not exists input jsonb;
alter table video_jobs add column if not exists started_at timestamptz not null default now();
create index if not exists video_jobs_after_idx on video_jobs (after_id) where after_id is not null;

-- Voice Studio: keys of its engines, entered by an administrator. The variables of the server stay a fallback.
create table if not exists voice_engines (
  id text primary key check (id in ('fish', 'qwen-cloud', 'qwen', 'elevenlabs', 'openai')),
  enabled boolean not null default false,
  api_key text not null default '',
  base_url text not null default '',
  workspace text not null default '',
  model text not null default '',
  voices text not null default '',
  updated_at timestamptz not null default now()
);
