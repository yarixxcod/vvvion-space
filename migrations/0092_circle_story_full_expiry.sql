-- Preserve each independent DM reply, but remove its app-generated link
-- whenever the story (or its author via FK cascade) is deleted.
create table circle_story_reply_refs (
  story_id uuid not null references circle_stories(id) on delete cascade,
  message_id text primary key references room_messages(id) on delete cascade,
  suffix text not null
);
create index circle_story_reply_refs_story_idx on circle_story_reply_refs(story_id);

-- The legacy renderer used this exact suffix in DMs. Backfill only a
-- trailing canonical story link sent to that story's author.
with legacy_dm as (
  select m.id, m.room_id, m.user_id, substring(m.body from E'\\n\\nhttps://vvvion[.]space/[?]place=chat&story=([0-9a-f-]{36})$') as story_id
  from room_messages m join rooms r on r.id=m.room_id and r.kind='dm'
  where length(m.body) <= 4000
)
insert into circle_story_reply_refs(story_id,message_id,suffix)
select s.id,d.id,E'\n\nhttps://vvvion.space/?place=chat&story=' || s.id::text
from legacy_dm d join circle_stories s on s.id::text=d.story_id
join room_members rm on rm.room_id=d.room_id and rm.user_id=s.author_id
where d.user_id <> s.author_id;

-- Older versions left seven-day markers. Drop their data but leave the
-- empty table so older release code can still start during rollback.
-- Old tombstones have no author, so leave user-sent DM text untouched
-- where we cannot establish who the original story author was.
delete from circle_story_expiry;

create function circle_strip_story_reply_links() returns trigger language plpgsql as $$
begin
  update room_messages m
  set body=left(m.body,length(m.body)-length(ref.suffix))
  from circle_story_reply_refs ref
  where ref.story_id=old.id and ref.message_id=m.id
    and length(m.body)>length(ref.suffix)
    and right(m.body,length(ref.suffix))=ref.suffix;
  return old;
end
$$;

create trigger circle_strip_story_reply_links
before delete on circle_stories
for each row execute function circle_strip_story_reply_links();
