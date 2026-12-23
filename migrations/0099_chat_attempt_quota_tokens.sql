-- Preserve the historic accounting for attempts without a separated quota total.
alter table chat_attempts add column if not exists quota_tokens integer check (quota_tokens >= 0);
