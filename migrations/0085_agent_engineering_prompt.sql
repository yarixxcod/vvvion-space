-- Singleton; NULL follows the built-in engineering prompt on future releases.
create table if not exists agent_engineering_prompt (
  id integer primary key check (id = 1),
  prompt text check (prompt is null or char_length(prompt) between 1 and 12000),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
insert into agent_engineering_prompt (id) values (1) on conflict (id) do nothing;
