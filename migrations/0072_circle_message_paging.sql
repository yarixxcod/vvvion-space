-- Per-sender recent limits use a single index range instead of scanning rooms.
create index if not exists room_messages_user_time_idx on room_messages (user_id, created_at);
create index if not exists room_files_user_time_idx on room_files (user_id, created_at);
