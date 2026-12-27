-- Cards of musicians now come from several places: Deezer, TheAudioDB and Wikipedia.
alter table music_artists add column if not exists fans integer not null default 0;
alter table music_artists add column if not exists albums integer not null default 0;
-- Other addresses of a photo, tried when the first one does not open.
alter table music_artists add column if not exists spare jsonb not null default '[]'::jsonb;
-- Cards that never got a picture are asked about again in the new places.
update music_artists set image = '', photo_at = null, checked_at = now() - interval '60 days' where photo = '' and not own;
