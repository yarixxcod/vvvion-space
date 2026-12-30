-- The look of the pet: drawn by a model from a picture or words, kept as a short code. The picture and the words are not kept. Additive; safe to repeat.
create table if not exists pet_looks (
  id uuid primary key,
  user_id text not null references "user" (id) on delete cascade,
  title text not null default '',
  code jsonb not null default '[]'::jsonb,
  state text not null default 'drawing' check (state in ('drawing', 'ready', 'failed')),
  error text not null default '',
  gone boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pet_looks_user_idx on pet_looks (user_id, created_at desc);
alter table pets add column if not exists look_id uuid references pet_looks (id) on delete set null;
