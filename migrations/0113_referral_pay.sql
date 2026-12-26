-- What was really paid for a person: the reward changed, and past a daily number nothing is paid.
alter table referral_joins add column if not exists paid integer not null default 1000;
