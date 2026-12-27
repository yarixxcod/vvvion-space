-- A public address of one finished thing from Projects. It always shows the last kept version.
create table if not exists project_links (
  token text primary key,
  artifact_id text not null unique references saved_artifacts (id) on delete cascade,
  user_id text not null references "user" ("id") on delete cascade,
  created_at timestamptz not null default now()
);
