-- One more engine that speaks by a sample, and the voices a person keeps: the recording is sealed like the files of chats.
alter table voice_engines drop constraint if exists voice_engines_id_check;
alter table voice_engines add constraint voice_engines_id_check check (id in ('fish', 'qwen-cloud', 'qwen', 'elevenlabs', 'openai', 'siliconflow'));
create table if not exists voice_samples (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  name text not null,
  -- What is said in the recording; empty when it was not recognised.
  words text not null default '',
  data text not null,
  seconds real not null default 0,
  made_at timestamptz not null default now()
);
create index if not exists voice_samples_user_idx on voice_samples (user_id, made_at desc);
