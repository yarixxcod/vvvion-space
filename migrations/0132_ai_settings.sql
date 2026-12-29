-- How the assistant looks and answers: one for the account, on the site and in the app. The words of the person lie sealed.
create table if not exists ai_settings (
  user_id text primary key references "user" (id) on delete cascade,
  face text not null default 'pebble',
  prompt text,
  voice boolean not null default false,
  updated_at timestamptz not null default now()
);
