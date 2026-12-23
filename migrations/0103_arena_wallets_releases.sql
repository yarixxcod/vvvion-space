-- The arena: one shared round a day, streaks and a weekly league. Results are replayed on the server.
create table if not exists game_days (
  day date primary key,
  game text not null,
  seed bigint not null
);

create table if not exists game_runs (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  game text not null,
  seed bigint not null,
  day date,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score integer,
  points integer,
  moves integer
);
create index if not exists game_runs_day_idx on game_runs (day, user_id) where day is not null;
create index if not exists game_runs_user_idx on game_runs (user_id, started_at desc);

create table if not exists game_streaks (
  user_id text primary key references "user" (id) on delete cascade,
  days integer not null default 0,
  best integer not null default 0,
  freezes integer not null default 0,
  last_day date
);

-- Public addresses a person watches in the bank. Keys and seed phrases are never asked for or stored.
create table if not exists crypto_wallets (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  chain text not null check (chain in ('ton', 'eth', 'btc')),
  address text not null,
  label text not null default '',
  report jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, chain, address)
);

-- Installers are taken from GitHub releases; this keeps the last checked one for each app.
create table if not exists github_releases (
  platform text primary key check (platform in ('android', 'windows')),
  release jsonb,
  etag text,
  checked_at timestamptz,
  error text
);
insert into github_releases (platform) values ('android'), ('windows') on conflict do nothing;
