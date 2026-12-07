create table if not exists assistant_names (
  user_id text primary key references "user" (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 32 and name = btrim(name))
);
