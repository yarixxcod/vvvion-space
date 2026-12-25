-- The Linux packages come from the same releases as the Windows installer.
alter table github_releases drop constraint if exists github_releases_platform_check;
alter table github_releases add constraint github_releases_platform_check check (platform in ('android', 'windows', 'linux'));
insert into github_releases (platform) values ('linux') on conflict do nothing;
