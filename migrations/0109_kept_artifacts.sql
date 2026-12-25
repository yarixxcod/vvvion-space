-- Artifacts are also kept by themselves: finished chat results, Forge projects and files made by the agent.
-- `auto` marks what the person has not kept by hand: only these give way when the shelf is full.
alter table saved_artifacts add column if not exists auto boolean not null default false;
alter table saved_artifacts drop constraint if exists saved_artifacts_kind_check;
alter table saved_artifacts add constraint saved_artifacts_kind_check check (kind in ('html', 'svg', 'document', 'code', 'file'));
create index if not exists saved_artifacts_auto_idx on saved_artifacts (user_id, updated_at) where auto;
