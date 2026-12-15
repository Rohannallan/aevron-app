-- User-chosen display name for personalization (login, agents, emails)
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS display_name text;

COMMENT ON COLUMN public.user_profiles.display_name IS
  'Name the thinker chose for Aevron to use in greetings and notifications.';
