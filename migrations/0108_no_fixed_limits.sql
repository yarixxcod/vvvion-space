-- The administrator's limits have no built-in ceiling any more, so they need a wider type.
alter table usage_policy alter column daily_requests type bigint, alter column daily_tokens type bigint;
alter table api_settings alter column daily_requests type bigint, alter column daily_tokens type bigint, alter column daily_images type bigint;
-- A guest has three questions and, separately, one picture.
alter table guest_quota add column if not exists images integer not null default 0;
