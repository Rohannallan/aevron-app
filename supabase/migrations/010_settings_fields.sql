alter table public.user_profiles
  add column if not exists topic_focus        text default null,
  add column if not exists reader_description text default null,
  add column if not exists publishing_cadence text default null,
  add column if not exists writing_tone       text default null;
