-- What the audio files of a person say about themselves: read once from the tags of each file.
create table if not exists music_tracks (
  user_id text not null references "user" ("id") on delete cascade,
  src text not null,
  file text not null,
  title text not null default '',
  artist text not null default '',
  album text not null default '',
  genre text not null default '',
  seconds integer not null default 0,
  added_at timestamptz not null default now(),
  read_at timestamptz not null default now(),
  primary key (user_id, src)
);
create index if not exists music_tracks_artist on music_tracks (user_id, lower(artist));

-- Musicians found in Wikipedia by those tags. One row serves everyone: it holds only public facts.
create table if not exists music_artists (
  key text primary key,
  name text not null,
  title text not null default '',
  about text not null default '',
  url text not null default '',
  image text not null default '',
  genres jsonb not null default '[]'::jsonb,
  found boolean not null default false,
  checked_at timestamptz not null default now()
);
