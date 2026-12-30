-- The tapper "Career at Fusion Catering": one save for one person, the same on the site and in the app.
create table if not exists game_careers (
  user_id text primary key references "user" ("id") on delete cascade,
  state jsonb not null,
  -- The last batch that was counted: a repeated request after a lost answer changes nothing.
  batch text not null default '',
  stage integer not null default 1,
  branches integer not null default 0,
  total double precision not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists game_careers_rank on game_careers (branches desc, stage desc, total desc);
