-- A photo of the profile that moves: a short silent square clip next to the still picture, which stays for every small place.
alter table profile_avatars add column if not exists motion text;

-- When the person was last here. Written at most a few times a day; asked only by the rule below.
create table if not exists account_seen (
  user_id text primary key references "user" ("id") on delete cascade,
  seen_at timestamptz not null default now()
);

-- "Delete my account if I do not come for so many months". No row: never.
create table if not exists account_away (
  user_id text primary key references "user" ("id") on delete cascade,
  months smallint not null check (months in (3, 6, 12, 18)),
  chosen_at timestamptz not null default now(),
  warned text check (warned in ('soon', 'last')),
  warned_at timestamptz
);
