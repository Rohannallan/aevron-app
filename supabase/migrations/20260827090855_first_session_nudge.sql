-- Day-2 first-session nudge: one email per user, never double-send.
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS first_session_nudge_sent_at timestamptz;

COMMENT ON COLUMN public.user_profiles.first_session_nudge_sent_at IS
  'When the 20–36h first-session email was sent. Null = never.';
