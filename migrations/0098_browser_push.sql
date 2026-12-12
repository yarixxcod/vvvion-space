-- A browser subscription lasts only as long as the sign-in that enabled it.
-- Native FCM tokens and account-level Android preferences are independent.
create table if not exists browser_push_subscriptions (
  endpoint text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  session_id text not null references "session" ("id") on delete cascade,
  p256dh text not null,
  auth_key text not null,
  last_seen_at timestamptz not null default now()
);
create index if not exists browser_push_user_recent
  on browser_push_subscriptions (user_id, last_seen_at desc);
create index if not exists browser_push_session on browser_push_subscriptions (session_id);
