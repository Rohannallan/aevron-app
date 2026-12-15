-- Short working title for each synthesis (essay-style name)

alter table public.syntheses
  add column if not exists title text;
