-- One player on every device: who looks at it now, and what was pressed there for the device that plays.
alter table music_now add column if not exists watched_at timestamptz;
alter table music_now add column if not exists ask jsonb;
alter table music_now add column if not exists asked_at timestamptz;

-- The card of a musician: years of the albums, a big photo, the register of foreign agents (our own word wins over the found one).
alter table music_artists add column if not exists releases jsonb not null default '[]'::jsonb;
alter table music_artists add column if not exists origin jsonb not null default '{}'::jsonb;
alter table music_artists add column if not exists photo_big boolean not null default false;
alter table music_artists add column if not exists agent boolean not null default false;
alter table music_artists add column if not exists agent_own boolean;
alter table music_artists add column if not exists enriched_at timestamptz;
-- There are more places to ask now: whoever has no story is asked about again.
update music_artists set checked_at = to_timestamp(0) where about = '';

-- What a song is about, told by a model once and then shared by everyone.
create table if not exists music_meanings (
  key text not null,
  lang text not null check (lang in ('ru', 'en', 'kk')),
  text text not null,
  made_at timestamptz not null default now(),
  primary key (key, lang)
);
