alter table saved_chats add column if not exists pinned boolean not null default false;
create index if not exists saved_chats_mobile_order on saved_chats (user_id, updated_at desc, id desc);
