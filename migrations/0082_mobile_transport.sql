create table if not exists mobile_idempotency (
  actor_id text not null,
  scope text not null,
  idem_key text not null,
  request_hash text not null,
  outcome jsonb,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  primary key (actor_id, scope, idem_key)
);
create index if not exists mobile_idempotency_expiry on mobile_idempotency (expires_at);

create table if not exists mobile_sync_baselines (
  actor_id text not null,
  watermark timestamptz not null,
  hashes jsonb not null,
  primary key (actor_id, watermark)
);
create index if not exists mobile_sync_baselines_watermark on mobile_sync_baselines (watermark);
