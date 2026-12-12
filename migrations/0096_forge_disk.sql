-- Permit ordinary documents on installations with the original media-only check.
alter table disk_files drop constraint if exists disk_files_kind_check;
alter table disk_files add constraint disk_files_kind_check check (kind in ('image','audio','file')) not valid;
create index if not exists disk_forge_recent on disk_files(user_id, created_at desc, id)
  where mime = 'application/vnd.vvvion.forge+json';
