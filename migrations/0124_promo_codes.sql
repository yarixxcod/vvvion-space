-- Promo codes. An administrator creates them; a person uses each one once.
create table if not exists promo_codes (
  code text primary key,
  kind text not null check (kind in ('bonus', 'vubli', 'premium', 'connect')),
  -- bonus: per cent on top of one top-up. vubli: how many. premium, connect: days.
  amount integer not null check (amount between 1 and 100000),
  title text not null default '',
  max_uses integer check (max_uses is null or max_uses > 0),
  min_rub integer not null default 0 check (min_rub >= 0),
  fresh_only boolean not null default false,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  enabled boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists promo_uses (
  id text primary key,
  code text not null references promo_codes (code) on delete cascade,
  user_id text not null references "user" (id) on delete cascade,
  -- waiting: a per cent that waits for the next top-up. used: given.
  state text not null default 'used' check (state in ('waiting', 'used')),
  topup_id text,
  given integer not null default 0,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique (code, user_id)
);
create index if not exists promo_uses_user_idx on promo_uses (user_id, state);
alter table vubli_topups add column if not exists promo_code text not null default '';
alter table vubli_topups add column if not exists promo_bonus bigint not null default 0;
