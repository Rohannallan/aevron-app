-- Resume mid thinking-profile setup after logout/login.
alter table public.user_profiles
  add column if not exists profile_setup_step text;

comment on column public.user_profiles.profile_setup_step is
  'Furthest thinking-profile step reached: output | preferences | import | complete';
