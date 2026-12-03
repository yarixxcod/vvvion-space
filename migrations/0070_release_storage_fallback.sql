alter table app_release add column if not exists fallback_from integer check (fallback_from >= 0);
alter table desktop_release add column if not exists fallback_from integer check (fallback_from >= 0);

create table if not exists release_fallback_chunks (
  platform text not null check (platform in ('android', 'windows')),
  slot smallint not null check (slot in (1, 2)),
  upload_id uuid,
  part_index integer not null check (part_index >= 0),
  data bytea not null check (octet_length(data) between 1 and 2097152),
  primary key (platform, slot, part_index)
);
