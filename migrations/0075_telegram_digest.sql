-- Daily digest consent belongs to the current private Telegram link.
create table if not exists telegram_digest_prefs (
  user_id text primary key references telegram_links(user_id) on delete cascade,
  chat_id text not null,
  consent_id text not null,
  minute_of_day smallint not null check (minute_of_day between 0 and 1439),
  tz text not null,
  weather boolean not null default false,
  next_run_at timestamptz not null
);

create index if not exists telegram_digest_due on telegram_digest_prefs(next_run_at, user_id);

-- Claim before network delivery: a timeout must not create duplicate messages.
create table if not exists telegram_digest_claims (
  user_id text not null references "user"(id) on delete cascade,
  local_day date not null,
  primary key (user_id, local_day)
);
create index if not exists telegram_digest_claims_date on telegram_digest_claims(local_day);
