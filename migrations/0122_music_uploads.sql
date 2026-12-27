-- Songs uploaded in the catalogue itself lie in the storage of the site; songs chosen from a Megadisk stay there.
-- "stored" is the size of an uploaded song, 0: the file is on a Megadisk. A song whose file is gone is not shown.
alter table music_catalog drop constraint if exists music_catalog_entry_id_fkey;
alter table music_catalog add column if not exists stored bigint not null default 0;
alter table music_catalog add column if not exists mime text not null default '';
-- Hand-written cards without a story take it from the open catalogues.
update music_artists set checked_at = now() - interval '60 days' where own and about = '';
