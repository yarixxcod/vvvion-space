-- Before ownership transfer existed, an owner could leave without transferring
-- the group. Restore those groups using the same ordering as today's leave flow.
-- Do not alter any group whose current owner is still a member.
with missing_owner as (
  select r.id, next.user_id
  from rooms r
  cross join lateral (
    select m.user_id from room_members m
    where m.room_id = r.id
    order by m.joined_at, m.user_id
    limit 1
  ) next
  where r.kind = 'group' and not exists (
    select 1 from room_members owner
    where owner.room_id = r.id and owner.user_id = r.created_by
  )
)
update rooms r set created_by = pick.user_id
from missing_owner pick where r.id = pick.id;
