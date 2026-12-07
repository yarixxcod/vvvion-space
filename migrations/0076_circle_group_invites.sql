-- One active, recipient-bound invite per group. Store only a token digest.
create table if not exists circle_group_invites (
  room_id text primary key references rooms (id) on delete cascade,
  issuer_id text not null references "user" (id) on delete cascade,
  recipient_id text not null references "user" (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  check (issuer_id <> recipient_id)
);

-- Transferred ownership invalidates prior invitations, even if later restored.
create or replace function circle_drop_transferred_invite() returns trigger
language plpgsql as $$
begin
  if old.created_by is distinct from new.created_by then
    delete from circle_group_invites where room_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists circle_drop_transferred_invite on rooms;
create trigger circle_drop_transferred_invite after update of created_by on rooms
  for each row execute function circle_drop_transferred_invite();
