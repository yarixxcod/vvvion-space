-- The pet of the AI: its joy, the way of care, the food in stock and the rewards. Additive; safe to repeat.
create table if not exists pets (
  user_id text primary key references "user" (id) on delete cascade,
  name text not null default '',
  joy real not null default 55 check (joy between 0 and 100),
  joy_at timestamptz not null default now(),
  last_food text,
  streak integer not null default 0,
  best integer not null default 0,
  rests integer not null default 1,
  run integer not null default 0,
  care_day date,
  fed_day date,
  stroke_day date,
  strokes integer not null default 0,
  treat_day date,
  fed_total integer not null default 0,
  premium_at timestamptz,
  remind boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pets_remind_idx on pets (care_day) where remind;

create table if not exists pet_food (
  user_id text not null references "user" (id) on delete cascade,
  food text not null,
  count integer not null default 0 check (count between 0 and 500),
  primary key (user_id, food)
);

create table if not exists pet_rewards (
  id text primary key,
  user_id text not null references "user" (id) on delete cascade,
  run integer not null,
  mark integer not null,
  vubli integer not null default 0,
  premium_days integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, run, mark)
);

insert into shop_prices (sku, title, note, section, price) values
  ('food:apple', 'Яблоко', 'Радость +8', 'food', 5),
  ('food:strawberry', 'Клубника', 'Радость +9', 'food', 6),
  ('food:banana', 'Банан', 'Радость +10', 'food', 7),
  ('food:cookie', 'Печенье', 'Радость +11', 'food', 8),
  ('food:milk', 'Молоко', 'Радость +11', 'food', 8),
  ('food:cheese', 'Сыр', 'Радость +13', 'food', 10),
  ('food:watermelon', 'Арбуз', 'Радость +13', 'food', 10),
  ('food:donut', 'Пончик', 'Радость +16', 'food', 12),
  ('food:cupcake', 'Капкейк', 'Радость +18', 'food', 14),
  ('food:ice-cream', 'Мороженое', 'Радость +19', 'food', 15),
  ('food:pizza', 'Пицца', 'Радость +25', 'food', 20),
  ('food:burger', 'Бургер', 'Радость +27', 'food', 22),
  ('food:sushi', 'Суши с лососем', 'Радость +34', 'food', 28)
on conflict (sku) do nothing;

do $$ begin
  if to_regclass('public.scheduled_jobs') is not null then insert into scheduled_jobs (name) values ('pet') on conflict (name) do nothing; end if;
end $$;
