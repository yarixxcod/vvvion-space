-- Seed the prior unlimited baseline; preserve any deliberately configured, non-default cap pair.
alter table usage_policy alter column daily_requests set default 30;
alter table usage_policy alter column daily_tokens set default 120000;
insert into usage_policy (id) values (1) on conflict (id) do nothing;
update usage_policy set daily_requests = 30, daily_tokens = 120000
where id = 1 and daily_requests is null and daily_tokens is null;

-- Existing grants remain valid until their original expiry and gain the new token credit.
alter table limit_boosts add column if not exists extra_tokens integer not null default 400000;
create index if not exists chat_attempts_quota_user_idx
on chat_attempts (user_id, created_at desc) where ok = true and user_id is not null;

-- Admission is serialized per account before calling built-in AI. Its separate
-- journal keeps provider/telemetry attempts untouched. First admission per
-- account switches counting without clearing its existing rolling window.
create table if not exists ai_quota_admissions (
  id text primary key,
  user_id text not null references "user"(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ai_quota_admissions_user_idx on ai_quota_admissions (user_id, created_at desc);
create index if not exists ai_quota_admissions_expiry_idx on ai_quota_admissions (created_at);
