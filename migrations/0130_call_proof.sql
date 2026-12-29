-- The numbers from which both sides of a call make the same four pictures.
alter table call_signals drop constraint if exists call_signals_kind_check;
alter table call_signals add constraint call_signals_kind_check check (kind in ('offer', 'answer', 'ice', 'media', 'proof'));
