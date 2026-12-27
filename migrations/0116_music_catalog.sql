-- The music of VVVion itself: files on the Megadisk of an administrator that everyone may listen to.
-- A deleted file leaves the catalogue by itself.
create table if not exists music_catalog (
  entry_id text primary key references mega_entries (id) on delete cascade,
  file text not null,
  title text not null default '',
  artist text not null default '',
  album text not null default '',
  genre text not null default '',
  seconds integer not null default 0,
  added_at timestamptz not null default now()
);
create table if not exists music_catalog_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  about text not null default '',
  cover text not null default '',
  cover_rev integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists music_catalog_items (
  id bigserial primary key,
  list_id uuid not null references music_catalog_lists (id) on delete cascade,
  entry_id text not null references music_catalog (entry_id) on delete cascade,
  unique (list_id, entry_id)
);

-- A photo is fetched from Wikipedia once and kept here: Wikimedia refuses frequent and odd requests.
-- "own": an administrator wrote this card, Wikipedia does not replace it.
alter table music_artists add column if not exists photo text not null default '';
alter table music_artists add column if not exists photo_type text not null default '';
alter table music_artists add column if not exists photo_at timestamptz;
alter table music_artists add column if not exists own boolean not null default false;
-- Only fixed widths are served since 2026; 480 is not one of them.
update music_artists set image = replace(image, '/480px-', '/500px-') where image like '%/480px-%';
-- Cards without a photo are asked about again.
update music_artists set checked_at = now() - interval '60 days' where image = '';
