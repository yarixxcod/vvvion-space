-- Higher daily limits for everyone. A pair the administrator has set by hand stays as it is.
alter table usage_policy alter column daily_requests set default 50;
alter table usage_policy alter column daily_tokens set default 300000;
update usage_policy set daily_requests = 50, daily_tokens = 300000
where id = 1 and daily_requests = 30 and daily_tokens = 120000;
