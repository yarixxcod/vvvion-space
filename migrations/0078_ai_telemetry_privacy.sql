-- Preserve attempt counts, but erase old message excerpts and prevent older binaries
-- still draining traffic (or a later web rollback) from writing them again.
create or replace function discard_chat_attempt_note() returns trigger
language plpgsql as $$
begin
  new.note := '';
  return new;
end;
$$;

drop trigger if exists discard_chat_attempt_note on chat_attempts;
create trigger discard_chat_attempt_note
before insert or update of note on chat_attempts
for each row when (new.note is distinct from '')
execute function discard_chat_attempt_note();

update chat_attempts set note = '' where note <> '';

alter table provider_usage_hourly
  add column if not exists reported_usage bigint not null default 0,
  add column if not exists prompt_tokens bigint not null default 0,
  add column if not exists completion_tokens bigint not null default 0,
  add column if not exists cache_reported bigint not null default 0,
  add column if not exists cached_prompt_tokens bigint not null default 0,
  add column if not exists headers_le_250 bigint not null default 0,
  add column if not exists headers_le_1000 bigint not null default 0,
  add column if not exists headers_le_3000 bigint not null default 0,
  add column if not exists headers_le_10000 bigint not null default 0,
  add column if not exists headers_le_30000 bigint not null default 0,
  add column if not exists headers_measured bigint not null default 0,
  add column if not exists failure_le_250 bigint not null default 0,
  add column if not exists failure_le_1000 bigint not null default 0,
  add column if not exists failure_le_3000 bigint not null default 0,
  add column if not exists failure_le_10000 bigint not null default 0,
  add column if not exists failure_le_30000 bigint not null default 0,
  add column if not exists failure_measured bigint not null default 0,
  add column if not exists priced_usage bigint not null default 0,
  add column if not exists estimated_cost_usd numeric(32,12) not null default 0;
