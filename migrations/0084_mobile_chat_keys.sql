-- 24-hour mobile chat/stop idempotency. Only digests are durable; no prompts,
-- replies, cookies or bearer tokens are stored in this replay ledger.
create table if not exists mobile_chat_keys (
  owner_digest char(64) not null,
  key_digest char(64) not null,
  operation text not null check (operation in ('chat', 'stop')),
  fingerprint char(64) not null,
  expires_at timestamptz not null,
  primary key (owner_digest, key_digest, operation)
);
create index if not exists mobile_chat_keys_expires_idx on mobile_chat_keys (expires_at);
