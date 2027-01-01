-- Listens by day: the chart of the week counts them, and one person cannot lift a song alone.
create table if not exists music_play_days (
  entry_id text not null,
  day date not null,
  user_id text not null references "user" ("id") on delete cascade,
  times integer not null default 1,
  primary key (entry_id, day, user_id)
);
create index if not exists music_play_days_day on music_play_days (day);

-- Games an administrator has taken away from everyone for a while.
create table if not exists hidden_games (
  id text primary key,
  hidden_by text references "user" ("id") on delete set null,
  at timestamptz not null default now()
);

-- Alarm clocks and timers. The phone rings by itself; the account only keeps them in step.
create table if not exists alarms (
  id uuid primary key,
  user_id text not null references "user" ("id") on delete cascade,
  kind text not null check (kind in ('alarm', 'timer')),
  hour smallint not null default 0 check (hour between 0 and 23),
  minute smallint not null default 0 check (minute between 0 and 59),
  days smallint not null default 0 check (days between 0 and 127),
  day date,
  seconds integer not null default 0 check (seconds between 0 and 86400),
  ends_at timestamptz,
  label text not null default '',
  sound text not null default 'dawn',
  buzz boolean not null default true,
  rising boolean not null default true,
  snooze smallint not null default 10 check (snooze between 1 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists alarms_mine on alarms (user_id);

-- Crashes of the app: the place in the code and the phone, no words of a person.
create table if not exists app_crashes (
  mark text not null,
  version text not null,
  kind text not null,
  place text not null default '',
  trace text not null default '',
  device text not null default '',
  system text not null default '',
  times integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (mark, version)
);
create index if not exists app_crashes_last on app_crashes (last_at desc);
