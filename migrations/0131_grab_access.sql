-- The sign-in of the administrator to a social network, for posts it shows only after one. The cookies lie sealed.
create table if not exists grab_access (
  site text primary key,
  cookies text not null,
  for_all boolean not null default false,
  added_by text references "user" (id) on delete set null,
  updated_at timestamptz not null default now()
);
