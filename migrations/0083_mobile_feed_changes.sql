-- Delta journal for the signed-in feed. The rows are only visible roots or
-- tombstones of roots that used to be visible. Never journal hidden post IDs.
create table if not exists mobile_feed_clock (
  id integer primary key check (id = 1),
  active_from timestamptz not null default clock_timestamp(),
  next_gc timestamptz not null default clock_timestamp()
);
insert into mobile_feed_clock (id) values (1) on conflict do nothing;

create table if not exists mobile_feed_changes (
  post_id text primary key,
  updated_at timestamptz not null,
  deleted boolean not null
);
create index if not exists mobile_feed_changes_time on mobile_feed_changes(updated_at, post_id);
create index if not exists mobile_feed_root_cursor on posts(created_at desc, id desc)
  where parent_id is null and hidden_at is null;

create or replace function mobile_note_feed_change(root_id text, gone boolean)
returns void language plpgsql as $$
begin
  if root_id is null then return; end if;
  -- Same lock as the mobile read watermark. Capture the change stamp only
  -- after taking it so a slow uncommitted writer cannot silently fall behind.
  perform pg_advisory_xact_lock(193089813);
  if exists (select 1 from mobile_feed_clock where id=1 and next_gc < clock_timestamp()) then
    update mobile_feed_clock set next_gc = clock_timestamp() + interval '1 day' where id=1;
    delete from mobile_feed_changes where updated_at < clock_timestamp() - interval '8 days';
  end if;
  if not gone and not exists (
    select 1 from posts where id = root_id and parent_id is null and hidden_at is null
  ) then return; end if;
  insert into mobile_feed_changes (post_id,updated_at,deleted)
    values (root_id,clock_timestamp(),gone)
    on conflict (post_id) do update set updated_at = excluded.updated_at, deleted = excluded.deleted;
end;
$$;

create or replace function mobile_note_post()
returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' and old.hidden_at is null then
    if old.parent_id is not null then
      perform mobile_note_feed_change(old.parent_id,false);
    elsif tg_op = 'DELETE' then
      perform mobile_note_feed_change(old.id,true);
    elsif new.hidden_at is not null or new.parent_id is not null or new.id <> old.id then
      perform mobile_note_feed_change(old.id,true);
    end if;
  end if;
  if tg_op <> 'DELETE' and new.hidden_at is null then
    perform mobile_note_feed_change(coalesce(new.parent_id,new.id),false);
  end if;
  return null;
end;
$$;
drop trigger if exists mobile_feed_post on posts;
create trigger mobile_feed_post after insert or update or delete on posts
  for each row execute function mobile_note_post();

create or replace function mobile_note_post_child()
returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then perform mobile_note_feed_change(old.post_id,false); end if;
  if tg_op <> 'DELETE' then perform mobile_note_feed_change(new.post_id,false); end if;
  return null;
end;
$$;
drop trigger if exists mobile_feed_likes on post_likes;
create trigger mobile_feed_likes after insert or update or delete on post_likes
  for each row execute function mobile_note_post_child();
drop trigger if exists mobile_feed_files on post_files;
create trigger mobile_feed_files after insert or update or delete on post_files
  for each row execute function mobile_note_post_child();

create or replace function mobile_note_feed_author()
returns trigger language plpgsql as $$
begin
  perform mobile_note_feed_change(p.id,false) from posts p
    where p.user_id = new.id and p.parent_id is null and p.hidden_at is null;
  return null;
end;
$$;
drop trigger if exists mobile_feed_authors on "user";
create trigger mobile_feed_authors after update of name,image on "user"
  for each row when (old.name is distinct from new.name or old.image is distinct from new.image)
  execute function mobile_note_feed_author();
