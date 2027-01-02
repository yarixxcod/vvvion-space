-- Songs taken out of the catalogue whose bytes still lie in the storage: they are removed from there until it works.
create table if not exists music_trash (
  entry_id text primary key,
  stored bigint not null,
  at timestamptz not null default now()
);
