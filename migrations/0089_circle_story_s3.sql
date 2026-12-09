-- Existing stories remain database-backed and readable during their original lifetime.
alter table circle_stories
  add column if not exists storage text not null default 'db'
  check (storage in ('db','s3','pending'));

-- No FK on purpose: after story/account removal the key must remain available
-- for durable object cleanup. Key derives solely from the random story UUID.
create table if not exists circle_story_objects (
  story_id uuid primary key,
  retry_at timestamptz not null default (now() + interval '5 minutes'),
  attempts integer not null default 0 check (attempts between 0 and 10)
);
create index if not exists circle_story_objects_retry_idx
  on circle_story_objects (retry_at, story_id);
