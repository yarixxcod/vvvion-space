-- No catalog model is opted in automatically. Normal chat and the public API
-- retain their own existing availability and entitlements.
alter table catalog_models add column if not exists forge_enabled boolean not null default false;
