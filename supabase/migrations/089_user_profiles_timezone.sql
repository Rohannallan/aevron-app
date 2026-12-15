-- Thinker IANA timezone for world-clock (deadlines, Explorer, agents).
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC';

ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_timezone_length;
ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_timezone_length
  CHECK (char_length(timezone) >= 1 AND char_length(timezone) <= 64);

COMMENT ON COLUMN public.user_profiles.timezone IS
  'IANA timezone (e.g. Asia/Kolkata). Synced from the browser; used for WORLD CLOCK and target_date urgency.';
