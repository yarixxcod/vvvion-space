-- Aggregates only. Historical rows have no timing samples or classified codes.
alter table provider_usage_hourly add column if not exists generation_samples bigint not null default 0;
alter table provider_usage_hourly add column if not exists generation_rate_sum double precision not null default 0;
alter table provider_usage_hourly add column if not exists error_counts jsonb not null default '{}'::jsonb;
