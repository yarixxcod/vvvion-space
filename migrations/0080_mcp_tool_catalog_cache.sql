-- Reuse verified discovery across workers. No bearer tokens, URL or remote session IDs.
create table if not exists mcp_tool_catalog_cache (
  user_id text not null references "user" (id) on delete cascade,
  endpoint_hash text not null check (endpoint_hash ~ '^[0-9a-f]{64}$'),
  credential_fingerprint text not null check (credential_fingerprint ~ '^[0-9a-f]{64}$'),
  catalog jsonb not null check (jsonb_typeof(catalog) = 'array'),
  expires_at timestamptz not null,
  primary key (user_id, endpoint_hash)
);
