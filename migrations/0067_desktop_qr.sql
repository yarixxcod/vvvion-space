create table if not exists desktop_qr_challenges (
  code_hash text primary key,
  proof_hash text not null,
  display_code text not null,
  expires_at timestamptz not null,
  approved_session_id text references "session" ("id") on delete cascade
);
create index if not exists desktop_qr_expires_idx on desktop_qr_challenges (expires_at);
