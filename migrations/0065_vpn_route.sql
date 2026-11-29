-- Connect sing-box overlay. The agent rebuilds config.json from base.json,
-- so domain filters and the extra outbound live here and ride along on pull.
-- route_prev is the one-step rollback. Secrets stay in these columns, not in logs.

alter table vpn_nodes add column if not exists route_overlay text not null default '';
alter table vpn_nodes add column if not exists route_prev text not null default '';
alter table vpn_nodes add column if not exists route_rev integer not null default 0;
alter table vpn_nodes add column if not exists route_applied_rev integer not null default 0;
alter table vpn_nodes add column if not exists route_error text not null default '';
alter table vpn_nodes add column if not exists agent_rev integer not null default 0;
