-- Live metrics updated by Agent 2 on every run
alter table public.writer_profiles
  add column if not exists ideas_count             int        not null default 0,
  add column if not exists themes_fingerprint      text[]     not null default '{}',
  add column if not exists avg_connection_strength float      not null default 0,
  add column if not exists last_profile_update     timestamptz;
