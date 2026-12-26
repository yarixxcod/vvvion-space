-- Notifications for the Android app over its own connection: they reach a phone without Google services too.
create table if not exists app_notices (
  id bigint generated always as identity primary key,
  user_id text not null references "user" ("id") on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists app_notices_user on app_notices (user_id, id);

-- Who has the app: nothing is kept for the rest.
create table if not exists app_devices (
  user_id text primary key references "user" ("id") on delete cascade,
  seen_at timestamptz not null default now()
);
