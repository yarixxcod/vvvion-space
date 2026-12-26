-- Calls between two people. The sound and the picture go straight from one device to the other; the server only introduces them.
create table if not exists calls (
  id text primary key,
  room_id text not null references rooms (id) on delete cascade,
  caller_id text not null references "user" (id) on delete cascade,
  callee_id text not null references "user" (id) on delete cascade,
  video boolean not null default false,
  state text not null default 'ringing' check (state in ('ringing', 'active', 'ended')),
  reason text,
  caller_device text not null,
  callee_device text,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  caller_seen timestamptz not null default now(),
  callee_seen timestamptz
);
create index if not exists calls_caller_live_idx on calls (caller_id) where state <> 'ended';
create index if not exists calls_callee_live_idx on calls (callee_id) where state <> 'ended';
create index if not exists calls_ended_idx on calls (ended_at) where state = 'ended';
create table if not exists call_signals (
  id bigserial primary key,
  call_id text not null references calls (id) on delete cascade,
  from_id text not null,
  kind text not null check (kind in ('offer', 'answer', 'ice', 'media')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists call_signals_call_idx on call_signals (call_id, id);
-- The relay for people whose networks do not let a direct connection through. The key is kept sealed.
create table if not exists call_relay (
  id int primary key default 1 check (id = 1),
  kind text not null check (kind in ('cloudflare', 'turn')),
  address text not null,
  secret text not null,
  updated_at timestamptz not null default now()
);
