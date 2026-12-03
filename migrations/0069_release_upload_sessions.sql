alter table app_release add column if not exists upload_id uuid;
alter table app_release add column if not exists chunk_bytes integer not null default 524288
  check (chunk_bytes in (524288, 2097152));

alter table desktop_release add column if not exists upload_id uuid;
alter table desktop_release add column if not exists chunk_bytes integer not null default 524288
  check (chunk_bytes in (524288, 2097152));

insert into app_release_pref (id) values (1) on conflict (id) do nothing;

create table if not exists release_upload_ids (
  platform text not null check (platform in ('android', 'windows')),
  upload_id uuid not null,
  primary key (platform, upload_id)
);
