-- A cover chosen by an administrator for a song of the catalogue. Empty: the cover inside the file is shown.
alter table music_catalog add column if not exists cover text not null default '';
alter table music_catalog add column if not exists cover_rev integer not null default 0;
