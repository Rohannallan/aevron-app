-- Shared finance live evidence pack on ideas (cross-agent reuse).
alter table public.ideas
  add column if not exists finance_live_pack jsonb;

comment on column public.ideas.finance_live_pack is
  'Shared finance live evidence pack (mode, as_of, structured fields, raw_evidence). Reused by Explorer and output agents until stale.';
