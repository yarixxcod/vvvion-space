-- The visual novel "Белая ночь": one save for one person, the same on the site and in the app.
create table if not exists game_novellas (
  user_id text primary key references "user" ("id") on delete cascade,
  -- The choices from the first line on: the server walks the same road and sees by itself what was reached.
  picks jsonb not null default '[]'::jsonb,
  at integer not null default -1,
  look jsonb not null default '{}'::jsonb,
  adult boolean not null default false,
  -- What was paid for stays for ever, also when the story is read again.
  owned text[] not null default '{}',
  wins text[] not null default '{}',
  endings text[] not null default '{}',
  chapters integer not null default 0,
  updated_at timestamptz not null default now()
);
