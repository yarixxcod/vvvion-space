-- Everything sent to the AI lies on the Disk of the person and takes its space there. Additive; safe to repeat.
alter table file_uploads add column if not exists folder_id text references disk_folders (id) on delete set null;
create index if not exists file_uploads_chat_idx on file_uploads (user_id, created_at desc) where room_id = 'chat';
create or replace function disk_used(owner text) returns bigint language sql stable as $$
  select (coalesce((select sum(bytes) from disk_files where user_id = owner), 0)
    + coalesce((select sum(size) from file_uploads where user_id = owner and room_id = 'chat' and received = size), 0))::bigint
$$;
