-- A second step after the password: a code of an authenticator app or a code by mail. Turned on by the person.
create table if not exists second_step (
  user_id text primary key references "user" (id) on delete cascade,
  -- Sealed by the key of the server.
  totp text not null default '',
  totp_next text not null default '',
  by_app boolean not null default false,
  by_mail boolean not null default false,
  -- Hashes of the spare codes; a used one leaves the list.
  spare text[] not null default '{}',
  -- The same code of the app never works twice.
  last_slot bigint not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists second_tickets (
  hash text primary key,
  user_id text not null references "user" (id) on delete cascade,
  -- How the first step was passed: with a code by mail the second one cannot be the mail again.
  first text not null default 'password' check (first in ('password', 'mail')),
  attempts integer not null default 0,
  expires_at timestamptz not null
);
create index if not exists second_tickets_expiry_idx on second_tickets (expires_at);
create table if not exists second_trust (
  hash text primary key,
  user_id text not null references "user" (id) on delete cascade,
  expires_at timestamptz not null,
  made_at timestamptz not null default now()
);
create index if not exists second_trust_user_idx on second_trust (user_id);
alter table mail_codes drop constraint if exists mail_codes_purpose_check;
