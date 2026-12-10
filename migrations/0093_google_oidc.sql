-- Browser-bound pending Google authentication, not a Better Auth session.
create table if not exists google_oidc_pending (
  id text primary key,
  state_hash text,
  verifier text,
  nonce text,
  next_path text not null,
  register boolean not null,
  legal_version text,
  subject text,
  email text,
  name text,
  code_hash text,
  attempts integer not null default 0,
  expires_at timestamptz not null
);
create index if not exists google_oidc_pending_expiry on google_oidc_pending(expires_at);
create table if not exists google_oidc_mail_rate (
  recipient_hash text primary key,
  window_start timestamptz not null,
  last_sent timestamptz not null,
  sent integer not null
);
create unique index if not exists google_oidc_unique_subject
  on account ("accountId") where "providerId" = 'vvvion-google';
create unique index if not exists google_oidc_unique_user
  on account ("userId") where "providerId" = 'vvvion-google';
