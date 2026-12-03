alter table mega_nodes add column if not exists domain text check (domain = lower(domain));
alter table mega_nodes add column if not exists domain_status text not null default 'none'
  check (domain_status in ('none', 'pending', 'ok', 'mismatch'));
alter table mega_nodes add column if not exists domain_checked_at timestamptz;
alter table mega_nodes add column if not exists tls_mode text not null default 'none'
  check (tls_mode in ('none', 'letsencrypt', 'pinned'));
alter table mega_nodes add column if not exists cert_fingerprint text
  check (cert_fingerprint ~ '^[a-f0-9]{64}$');
alter table mega_nodes add column if not exists cert_expires_at timestamptz;
alter table mega_nodes add column if not exists agent_version integer not null default 0;
alter table mega_nodes add column if not exists total_bytes bigint;
alter table mega_nodes add column if not exists free_bytes bigint;
alter table mega_nodes add column if not exists reserved_bytes bigint;
alter table mega_nodes add column if not exists floor_bytes bigint check (floor_bytes >= 1073741824);
alter table mega_nodes add column if not exists health_at timestamptz;
alter table mega_nodes add column if not exists cert_pem text;
alter table mega_nodes add column if not exists floor_override_bytes bigint check (floor_override_bytes >= 1073741824);
alter table mega_nodes add column if not exists domain_detail text not null default '';

create unique index if not exists mega_nodes_domain_idx on mega_nodes (domain) where domain is not null;
alter table mega_nodes add column if not exists tls_domain text;
alter table mega_nodes add column if not exists install_until timestamptz;
alter table mega_entries add column if not exists agent_reserved boolean not null default false;
