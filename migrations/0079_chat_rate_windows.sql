-- Shared rolling windows; rate identifiers are keyed digests, never raw addresses.
create table if not exists chat_rate_windows (
  bucket text primary key,
  hits smallint not null check (hits > 0),
  expires_at timestamptz not null
);
create index if not exists chat_rate_windows_expiry_idx on chat_rate_windows (expires_at);

-- Used only if no server-managed signing secret is configured.
create table if not exists chat_rate_key (
  id boolean primary key default true check (id),
  key text not null default (gen_random_uuid()::text || gen_random_uuid()::text)
);
insert into chat_rate_key (id) values (true) on conflict do nothing;
