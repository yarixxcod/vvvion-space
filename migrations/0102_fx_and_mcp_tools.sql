-- Daily rates never change once published, so each day is fetched only once.
create table if not exists fx_daily (
  day date primary key,
  rates jsonb not null check (jsonb_typeof(rates) = 'object'),
  saved_at timestamptz not null default now()
);

-- Tools whose server says nothing about being read-only. The owner may switch
-- them on one by one; tools marked as writing stay blocked.
alter table mcp_account_servers add column if not exists unmarked_tools jsonb not null default '[]';
alter table mcp_account_servers drop constraint if exists mcp_account_servers_slot_check;
alter table mcp_account_servers add constraint mcp_account_servers_slot_check check (slot between 0 and 7);

-- The floating Vubli rate reads purchases of the last days.
create index if not exists wallet_transfers_spend on wallet_transfers (created_at) where to_id is null and from_id is not null;
